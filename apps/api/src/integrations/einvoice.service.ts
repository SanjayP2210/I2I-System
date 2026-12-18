import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  EINVOICE_DOC, EinvoiceOperation, EinvoiceStatus, einvoiceRequired, einvoiceRetryOperation, einvoiceRetryRefusal, gspSettingsOf, GspSettings, irnCancelRefusal, jobAfterFailure, NOTE_EINVOICE_DOC,
  NoteKind, noteEinvoiceRequired, round,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { EinvoicePayload, gspAdapterFor, GspError, IrnResult, safeError } from './gsp.adapter';
import { GspCredentialService } from './gsp-credentials';
import { JobOutcome, JobQueue } from './job-queue';
import { creditNotePayload, einvoiceDate } from './note-einvoice';
import { SecretBoxError } from './secret-box';

type Tx = Prisma.TransactionClient;
type Db = Tx | PrismaService;
const fail = (code: string, message: string) => new BadRequestException({ code, message });
const n = (v: unknown) => Number(v ?? 0);
/** The GSP's own status and error codes, for the log row. */
const answerOf = (e: unknown) => (e instanceof GspError && e.answer ? { httpStatus: e.answer.status, errorCode: e.answer.codes.join(',').slice(0, 100) || undefined } : {});

/** Queued in a transaction; handed to the queue after the commit (dispatch). */
export interface QueuedJob { logId: string; tenantId: string; maxAttempts: number }

/** What a job is for: a sales invoice, or a credit note (4c-1). */
type Target = { kind: 'invoice' | 'note'; id: string };
/** The e-invoice state of a target, as the job needs it. */
interface TargetDoc { status: string; einvoiceStatus: string; irn: string | null; reason: string | null; ewayNo: string | null; gstin: string }

/**
 * E-invoice and e-way bill through the company's GSP (01 #10, 04 IntegrationsModule). Issuing an invoice queues a
 * GENERATE job in the same transaction (a row in int_einvoice_log and the invoice's e-invoice status PENDING); after
 * the commit the job goes to the background queue, so the user's request never waits for the GSP. The job calls the
 * adapter with the decrypted credentials, retries a failure that may pass (attempts and back-off from Settings and
 * the queue), then copies the IRN, acknowledgement, signed QR and e-way bill to the invoice, or marks it FAILED. A
 * failed invoice stays issued and usable and shows in the pending-IRN list until a user retries it. Cancelling an
 * issued invoice with an IRN queues a CANCEL job (within the GST portal's window). Every outcome is audited.
 * 4c-1: a posted credit note of a registered customer gets its IRN the same way (document type CRN, the invoice it
 * reduces as the preceding document), with the same jobs, retries, cancel window and audit.
 */
@Injectable()
export class EinvoiceService implements OnModuleInit {
  private readonly log = new Logger('Einvoice');
  constructor(private prisma: PrismaService, private audit: AuditService, private creds: GspCredentialService, private queue: JobQueue) {}

  onModuleInit() {
    this.queue.start('einvoice', (logId, attempt) => this.process(logId, attempt));
  }

  async gsp(db: Db, tenantId: string): Promise<GspSettings> {
    const t = await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    return gspSettingsOf((t.settings as { gsp?: Partial<GspSettings> } | null)?.gsp);
  }

  // ---------------------------------------------------------------- targets

  private entity(t: Target) { return t.kind === 'invoice' ? EINVOICE_DOC.docType : NOTE_EINVOICE_DOC.docType; }

  private async doc(db: Db, tenantId: string, t: Target): Promise<TargetDoc> {
    if (t.kind === 'invoice') {
      const i = await db.invoice.findFirstOrThrow({ where: { id: t.id, tenantId }, select: { status: true, einvoiceStatus: true, irn: true, reason: true, ewayNo: true, gstin: true } });
      return i;
    }
    const x = await db.note.findFirstOrThrow({ where: { id: t.id, tenantId }, select: { status: true, einvoiceStatus: true, irn: true, reason: true, branch: { select: { gstin: true } } } });
    return { ...x, ewayNo: null, gstin: x.branch.gstin ?? '' };
  }

  private async setDoc(tx: Tx, tenantId: string, t: Target, data: Prisma.InvoiceUpdateInput & Prisma.NoteUpdateInput) {
    if (t.kind === 'invoice') await tx.invoice.update({ where: { id: t.id, tenantId }, data });
    else await tx.note.update({ where: { id: t.id, tenantId }, data });
  }

  private targetOf(job: { invoiceId: string | null; noteId: string | null }): Target {
    return job.noteId ? { kind: 'note', id: job.noteId } : { kind: 'invoice', id: job.invoiceId! };
  }

  /** Creates the job row and sets the target's e-invoice status, inside the caller's transaction. */
  private async enqueueInTx(tx: Tx, u: AuthUser, t: Target, operation: EinvoiceOperation, gsp: GspSettings): Promise<QueuedJob> {
    const row = await tx.einvoiceLog.create({
      data: {
        tenantId: u.tenantId, ...(t.kind === 'invoice' ? { invoiceId: t.id } : { noteId: t.id }), operation, provider: gsp.provider, status: 'QUEUED', maxAttempts: gsp.maxAttempts,
        queuedBy: u.userId, createdBy: u.userId, updatedBy: u.userId,
      },
    });
    const status: EinvoiceStatus = operation === 'GENERATE' ? 'PENDING' : 'CANCEL_PENDING';
    await this.setDoc(tx, u.tenantId, t, { einvoiceStatus: status });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'EINVOICE_QUEUED', entity: this.entity(t), entityId: t.id, after: { operation, provider: gsp.provider, logId: row.id } }, tx);
    return { logId: row.id, tenantId: u.tenantId, maxAttempts: gsp.maxAttempts };
  }

  /** Cancel of a target with an IRN: a CANCEL job within the window; a pending or failed IRN needs none. */
  private async cancelTarget(tx: Tx, u: AuthUser, t: Target, d: { einvoiceStatus: string; irnAt: Date | null }, after: string): Promise<QueuedJob | null> {
    const status = d.einvoiceStatus as EinvoiceStatus;
    if (status === 'GENERATED') {
      const gsp = await this.gsp(tx, u.tenantId);
      const why = d.irnAt ? irnCancelRefusal(d.irnAt, new Date(), gsp.irnCancelHours) : null;
      if (why) throw fail('IRN_CANCEL_WINDOW_PASSED', why.replace('issue a credit note (Phase 4)', after));
      return this.enqueueInTx(tx, u, t, 'CANCEL', gsp);
    }
    if (status === 'PENDING' || status === 'FAILED') await this.setDoc(tx, u.tenantId, t, { einvoiceStatus: 'NOT_REQUIRED' });
    return null;
  }

  /** A user retries a failed job: the target's rowVersion must match. */
  private async retryTarget(u: AuthUser, t: Target, rowVersion: number) {
    const job = await this.prisma.$transaction(async (tx) => {
      const d = await this.doc(tx, u.tenantId, t);
      const why = einvoiceRetryRefusal(d.status, d.einvoiceStatus as EinvoiceStatus);
      if (why) throw fail('INVALID_STATUS', why);
      const res = t.kind === 'invoice'
        ? await tx.invoice.updateMany({ where: { id: t.id, tenantId: u.tenantId, rowVersion }, data: versionBump(u) })
        : await tx.note.updateMany({ where: { id: t.id, tenantId: u.tenantId, rowVersion }, data: versionBump(u) });
      assertVersionMatched(res.count);
      const gsp = await this.gsp(tx, u.tenantId);
      if (!gsp.enabled || !gsp.provider) throw fail('GSP_NOT_SET', 'Turn on the GSP and choose a provider in Settings first');
      const operation = einvoiceRetryOperation(d.status, d.einvoiceStatus as EinvoiceStatus)!;
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'EINVOICE_RETRY', entity: this.entity(t), entityId: t.id, before: { einvoiceStatus: d.einvoiceStatus }, after: { operation } }, tx);
      return this.enqueueInTx(tx, u, t, operation, gsp);
    });
    await this.dispatch(job);
  }

  // ---------------------------------------------------------------- invoices

  /** On issue (in the issue transaction): queues the IRN when the company uses a GSP and the buyer is registered (B2B). */
  async onIssued(tx: Tx, u: AuthUser, invoiceId: string): Promise<QueuedJob | null> {
    const gsp = await this.gsp(tx, u.tenantId);
    const inv = await tx.invoice.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: invoiceId }, select: { invoiceTotal: true, party: { select: { gstin: true } } } });
    // 5b: an invoice of no value (free replacement) is not a supply for consideration, so it takes no IRN.
    if (Number(inv.invoiceTotal) === 0) return null;
    return einvoiceRequired(gsp, inv.party.gstin) ? this.enqueueInTx(tx, u, { kind: 'invoice', id: invoiceId }, 'GENERATE', gsp) : null;
  }

  /**
   * On cancelling an issued invoice (in its transaction): an IRN is cancelled on the GST portal by a CANCEL job, and
   * only within the window after it was generated (refused after it: a credit note reverses the invoice). An invoice
   * whose IRN was never generated needs none: queued GENERATE jobs are skipped once they see the cancel.
   */
  async onCancel(tx: Tx, u: AuthUser, inv: { id: string; einvoiceStatus: string; irnAt: Date | null }): Promise<QueuedJob | null> {
    return this.cancelTarget(tx, u, { kind: 'invoice', id: inv.id }, inv, 'issue a credit note (Phase 4)');
  }

  /** A user retries a failed job (dis.einvoice.create): the invoice's rowVersion must match. */
  retry(u: AuthUser, invoiceId: string, rowVersion: number) { return this.retryTarget(u, { kind: 'invoice', id: invoiceId }, rowVersion); }

  /** The jobs of one invoice, newest first (request and response included; they never hold credentials). */
  jobs(tenantId: string, invoiceId: string) {
    return this.prisma.einvoiceLog.findMany({ where: { tenantId, invoiceId }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  // ---------------------------------------------------------------- credit notes (4c-1)

  /** On posting a note (in its transaction): a credit note of a GST-registered customer queues its IRN when the company uses a GSP. */
  async onNotePosted(tx: Tx, u: AuthUser, noteId: string): Promise<QueuedJob | null> {
    const gsp = await this.gsp(tx, u.tenantId);
    const note = await tx.note.findUniqueOrThrow({ where: { tenantId: u.tenantId, id: noteId }, select: { kind: true, party: { select: { gstin: true } } } });
    return noteEinvoiceRequired(gsp, note.kind as NoteKind, note.party.gstin) ? this.enqueueInTx(tx, u, { kind: 'note', id: noteId }, 'GENERATE', gsp) : null;
  }

  /** On cancelling a posted credit note: its IRN is cancelled within the GST portal's window (after it the note stays). */
  onNoteCancel(tx: Tx, u: AuthUser, note: { id: string; einvoiceStatus: string; irnAt: Date | null }): Promise<QueuedJob | null> {
    return this.cancelTarget(tx, u, { kind: 'note', id: note.id }, note, 'the credit note stands; raise a debit entry instead');
  }

  /** A user retries a failed job of a credit note (acc.note_einvoice.create): the note's rowVersion must match. */
  retryNote(u: AuthUser, noteId: string, rowVersion: number) { return this.retryTarget(u, { kind: 'note', id: noteId }, rowVersion); }

  /** The jobs of one note, newest first. */
  noteJobs(tenantId: string, noteId: string) {
    return this.prisma.einvoiceLog.findMany({ where: { tenantId, noteId }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  /** After the commit: hands the job to the queue. If the queue cannot take it, the job is marked failed (a user can retry). */
  async dispatch(job: QueuedJob | null): Promise<void> {
    if (!job) return;
    try {
      await this.queue.add(job.logId, job.maxAttempts);
    } catch (e) {
      this.log.error(`Queue unavailable for job ${job.logId}: ${(e as Error).message}`);
      await this.finishFailed(job.logId, job.tenantId, `Job queue unavailable: ${safeError(e)}`, 0);
    }
  }

  // ---------------------------------------------------------------- the job

  /** The invoice in the e-invoice schema shape: seller, buyer, lines, values and, with transport details, the e-way bill part. */
  private async payload(db: Db, tenantId: string, invoiceId: string): Promise<EinvoicePayload> {
    const inv = await db.invoice.findFirstOrThrow({
      where: { id: invoiceId, tenantId },
      include: { party: { select: { gstin: true, name: true, state: { select: { gstStateCode: true } } } }, lines: { include: { hsn: { select: { code: true } } }, orderBy: { seq: 'asc' } } },
    });
    const transport = inv.vehicleNo || inv.transporterGstin || inv.lrNo;
    return {
      Version: '1.1', TranDtls: { TaxSch: 'GST', SupTyp: 'B2B' },
      DocDtls: { Typ: 'INV', No: inv.docNo ?? '', Dt: einvoiceDate(inv.docDate) },
      SellerDtls: { Gstin: inv.gstin },
      BuyerDtls: { Gstin: inv.party.gstin ?? '', LglNm: inv.party.name, Pos: inv.party.state?.gstStateCode ?? '' },
      ItemList: inv.lines.map((l) => ({
        SlNo: String(l.seq), HsnCd: l.hsn.code, Qty: n(l.qty), UnitPrice: n(l.rate), AssAmt: n(l.amount), GstRt: n(l.gstRate),
        IgstAmt: n(l.igstAmount), CgstAmt: n(l.cgstAmount), SgstAmt: n(l.sgstAmount), TotItemVal: round(n(l.amount) + n(l.igstAmount) + n(l.cgstAmount) + n(l.sgstAmount), 2),
      })),
      ValDtls: { AssVal: n(inv.taxableTotal) + n(inv.nonTaxableTotal), CgstVal: n(inv.cgstTotal), SgstVal: n(inv.sgstTotal), IgstVal: n(inv.igstTotal), RndOffAmt: n(inv.roundOff), TotInvVal: n(inv.invoiceTotal) },
      ...(transport ? {
        EwbDtls: {
          TransName: inv.transporterName ?? undefined, TransId: inv.transporterGstin ?? undefined, TransMode: inv.transportMode ?? undefined,
          VehNo: inv.vehicleNo ?? undefined, TransDocNo: inv.lrNo ?? undefined, TransDocDt: inv.lrDate ? einvoiceDate(inv.lrDate) : undefined,
        },
      } : {}),
    };
  }

  /** A credit note in the e-invoice schema shape (CRN with the invoice it reduces). */
  private async notePayload(db: Db, tenantId: string, noteId: string): Promise<EinvoicePayload> {
    const note = await db.note.findFirstOrThrow({
      where: { id: noteId, tenantId },
      include: { party: { select: { gstin: true, name: true, state: { select: { gstStateCode: true } } } }, lines: { include: { hsn: { select: { code: true } } }, orderBy: { seq: 'asc' } } },
    });
    const inv = await db.invoice.findFirstOrThrow({ where: { id: note.sourceId, tenantId }, select: { docNo: true, docDate: true, gstin: true } });
    return creditNotePayload({
      ...note, party: { gstin: note.party.gstin, name: note.party.name, stateCode: note.party.state?.gstStateCode ?? null },
      lines: note.lines.map((l) => ({ ...l, hsnCode: l.hsn?.code ?? null })), invoice: inv,
    });
  }

  /**
   * Runs one attempt of a job (called by the queue). Returns RETRY when the attempt failed and another may pass,
   * DONE otherwise. Idempotent: a job already finished is not run again; a GENERATE job for an invoice or note
   * cancelled in the meantime is skipped.
   */
  async process(logId: string, attempt: number): Promise<JobOutcome> {
    // tenant-scan: ok queue job: the id comes from the queue, not from a user; every write below uses the log's own tenantId
    const job = await this.prisma.einvoiceLog.findUnique({ where: { id: logId } });
    if (!job || ['SUCCESS', 'SKIPPED', 'FAILED'].includes(job.status)) return 'DONE';
    const { tenantId } = job;
    const t = this.targetOf(job);
    const d = await this.doc(this.prisma, tenantId, t);
    if (job.operation === 'GENERATE' && d.status !== 'AU') {
      await this.prisma.einvoiceLog.update({ where: { tenantId, id: logId }, data: { status: 'SKIPPED', error: `The ${t.kind === 'invoice' ? 'invoice is no longer issued' : 'note is no longer posted'}`, finishedAt: new Date() } });
      return 'DONE';
    }
    await this.prisma.einvoiceLog.update({ where: { tenantId, id: logId }, data: { status: 'RUNNING', attempts: attempt, startedAt: new Date() } });
    const gsp = await this.gsp(this.prisma, tenantId);
    let creds: Awaited<ReturnType<GspCredentialService['load']>> | undefined;
    try {
      creds = await this.creds.load(tenantId, gsp.username);
      const adapter = gspAdapterFor(job.provider, { company: tenantId, settings: { ...gsp, provider: job.provider } });
      if (job.operation === 'GENERATE') {
        const request = t.kind === 'invoice' ? await this.payload(this.prisma, tenantId, t.id) : await this.notePayload(this.prisma, tenantId, t.id);
        await this.prisma.einvoiceLog.update({ where: { tenantId, id: logId }, data: { request: request as object } });
        const r = await adapter.generateIrn(request, creds);
        let followUp: QueuedJob | null = null;
        await this.prisma.$transaction(async (tx) => {
          const at = { ackDate: new Date(r.ackDate), ewayDate: r.ewayDate ? new Date(r.ewayDate) : null, ewayValidUntil: r.ewayValidUntil ? new Date(r.ewayValidUntil) : null };
          await tx.einvoiceLog.update({ where: { tenantId, id: logId }, data: { status: 'SUCCESS', response: r.raw as object, error: null, irn: r.irn, ackNo: r.ackNo, signedQr: r.signedQr, ewayNo: r.ewayNo ?? null, ...at, finishedAt: new Date() } });
          await this.setGenerated(tx, tenantId, t, r, d, at);
          await this.audit.log({ tenantId, userId: job.queuedBy ?? undefined, action: 'IRN_GENERATED', entity: this.entity(t), entityId: t.id, after: { irn: r.irn, ackNo: r.ackNo, ewayNo: r.ewayNo ?? null, logId } }, tx);
          // Cancelled while the GSP was answering: the new IRN is cancelled straight away.
          const now = await this.doc(tx, tenantId, t);
          if (now.status === 'CN') followUp = await this.enqueueInTx(tx, { tenantId, userId: job.queuedBy } as AuthUser, t, 'CANCEL', gsp);
        });
        await this.dispatch(followUp);
      } else {
        if (!d.irn) throw new GspError(`The ${t.kind} has no IRN to cancel`, false);
        const reason = d.reason ?? 'Cancelled';
        await this.prisma.einvoiceLog.update({ where: { tenantId, id: logId }, data: { request: { Irn: d.irn, CnlRsn: '4', CnlRem: reason.slice(0, 100) } } });
        const r = await adapter.cancelIrn(d.irn, reason, creds, d.gstin);
        await this.prisma.$transaction(async (tx) => {
          await tx.einvoiceLog.update({ where: { tenantId, id: logId }, data: { status: 'SUCCESS', response: r.raw as object, error: null, irn: d.irn, finishedAt: new Date() } });
          await this.setDoc(tx, tenantId, t, { einvoiceStatus: 'CANCELLED', irnCancelledAt: new Date(r.cancelDate) });
          await this.audit.log({ tenantId, userId: job.queuedBy ?? undefined, action: 'IRN_CANCELLED', entity: this.entity(t), entityId: t.id, after: { irn: d.irn, logId } }, tx);
        });
      }
      return 'DONE';
    } catch (e) {
      const message = safeError(e, creds);
      const retryable = e instanceof GspError ? e.retryable : !(e instanceof SecretBoxError);
      if (jobAfterFailure(attempt, job.maxAttempts, retryable) === 'RETRY') {
        await this.prisma.einvoiceLog.update({ where: { tenantId, id: logId }, data: { status: 'QUEUED', error: message, ...answerOf(e) } });
        return 'RETRY';
      }
      await this.finishFailed(logId, tenantId, message, attempt, answerOf(e));
      return 'DONE';
    }
  }

  /** The IRN on the target: an invoice also takes the e-way bill; a note only the IRN, acknowledgement and QR. */
  private async setGenerated(tx: Tx, tenantId: string, t: Target, r: IrnResult, d: TargetDoc, at: { ackDate: Date; ewayDate: Date | null; ewayValidUntil: Date | null }) {
    const base = { einvoiceStatus: 'GENERATED', irn: r.irn, irnAt: new Date(), ackNo: r.ackNo, signedQr: r.signedQr, ackDate: at.ackDate };
    if (t.kind === 'invoice') await tx.invoice.update({ where: { id: t.id, tenantId }, data: { ...base, ewayNo: r.ewayNo ?? d.ewayNo, ewayDate: at.ewayDate, ewayValidUntil: at.ewayValidUntil } });
    else await tx.note.update({ where: { id: t.id, tenantId }, data: base });
  }

  /** The job failed for good: the document stays, its e-invoice status FAILED (or CANCEL_FAILED), in the pending-IRN list. */
  private async finishFailed(logId: string, tenantId: string, message: string, attempt: number, answer: { httpStatus?: number; errorCode?: string } = {}) {
    await this.prisma.$transaction(async (tx) => {
      const job = await tx.einvoiceLog.update({ where: { id: logId, tenantId }, data: { status: 'FAILED', error: message, finishedAt: new Date(), deadLetteredAt: new Date(), ...answer, ...(attempt ? { attempts: attempt } : {}) } });
      const t = this.targetOf(job);
      const status: EinvoiceStatus = job.operation === 'GENERATE' ? 'FAILED' : 'CANCEL_FAILED';
      const from = job.operation === 'GENERATE' ? 'PENDING' : 'CANCEL_PENDING';
      if (t.kind === 'invoice') await tx.invoice.updateMany({ where: { id: t.id, tenantId: job.tenantId, einvoiceStatus: from }, data: { einvoiceStatus: status } });
      else await tx.note.updateMany({ where: { id: t.id, tenantId: job.tenantId, einvoiceStatus: from }, data: { einvoiceStatus: status } });
      await this.audit.log({ tenantId: job.tenantId, userId: job.queuedBy ?? undefined, action: 'EINVOICE_FAILED', entity: this.entity(t), entityId: t.id, after: { operation: job.operation, logId, attempts: job.attempts }, reason: message }, tx);
    });
    // The dead letter (6c): kept for the operator beside the log row; a user's retry makes a new job.
    await this.queue.deadLetter(logId, message).catch((e: unknown) => this.log.error(`Dead letter of ${logId}: ${(e as Error).message}`));
  }
}

import { BadRequestException, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  EINVOICE_DOC, EinvoiceOperation, EinvoiceStatus, einvoiceRequired, einvoiceRetryOperation, einvoiceRetryRefusal, gspSettingsOf, GspSettings, irnCancelRefusal, jobAfterFailure, round,
} from '@erp/shared';
import { PrismaService } from '../prisma.service';
import { AuditService } from '../common/audit.service';
import { AuthUser } from '../common/auth';
import { assertVersionMatched, versionBump } from '../common/versioning';
import { EinvoicePayload, gspAdapterFor, GspError, safeError } from './gsp.adapter';
import { GspCredentialService } from './gsp-credentials';
import { JobOutcome, JobQueue } from './job-queue';
import { SecretBoxError } from './secret-box';

type Tx = Prisma.TransactionClient;
const fail = (code: string, message: string) => new BadRequestException({ code, message });
const n = (v: unknown) => Number(v ?? 0);
const ymdIn = (d: Date) => d.toISOString().slice(0, 10).split('-').reverse().join('/'); // dd/mm/yyyy, as the e-invoice schema wants

/** Queued in a transaction; handed to the queue after the commit (dispatch). */
export interface QueuedJob { logId: string; maxAttempts: number }

/**
 * E-invoice and e-way bill through the company's GSP (01 #10, 04 IntegrationsModule). Issuing an invoice queues a
 * GENERATE job in the same transaction (a row in int_einvoice_log and the invoice's e-invoice status PENDING); after
 * the commit the job goes to the background queue, so the user's request never waits for the GSP. The job calls the
 * adapter with the decrypted credentials, retries a failure that may pass (attempts and back-off from Settings and
 * the queue), then copies the IRN, acknowledgement, signed QR and e-way bill to the invoice, or marks it FAILED. A
 * failed invoice stays issued and usable and shows in the pending-IRN list until a user retries it. Cancelling an
 * issued invoice with an IRN queues a CANCEL job (within the GST portal's window). Every outcome is audited.
 */
@Injectable()
export class EinvoiceService implements OnModuleInit {
  private readonly log = new Logger('Einvoice');
  constructor(private prisma: PrismaService, private audit: AuditService, private creds: GspCredentialService, private queue: JobQueue) {}

  onModuleInit() {
    this.queue.start('einvoice', (logId, attempt) => this.process(logId, attempt));
  }

  async gsp(db: Tx | PrismaService, tenantId: string): Promise<GspSettings> {
    const t = await db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    return gspSettingsOf((t.settings as { gsp?: Partial<GspSettings> } | null)?.gsp);
  }

  /** Creates the job row and sets the invoice's e-invoice status, inside the caller's transaction. */
  private async enqueueInTx(tx: Tx, u: AuthUser, invoiceId: string, operation: EinvoiceOperation, gsp: GspSettings): Promise<QueuedJob> {
    const row = await tx.einvoiceLog.create({
      data: { tenantId: u.tenantId, invoiceId, operation, provider: gsp.provider, status: 'QUEUED', maxAttempts: gsp.maxAttempts, queuedBy: u.userId, createdBy: u.userId, updatedBy: u.userId },
    });
    const status: EinvoiceStatus = operation === 'GENERATE' ? 'PENDING' : 'CANCEL_PENDING';
    await tx.invoice.update({ where: { id: invoiceId }, data: { einvoiceStatus: status } });
    await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'EINVOICE_QUEUED', entity: EINVOICE_DOC.docType, entityId: invoiceId, after: { operation, provider: gsp.provider, logId: row.id } }, tx);
    return { logId: row.id, maxAttempts: gsp.maxAttempts };
  }

  /** On issue (in the issue transaction): queues the IRN when the company uses a GSP and the buyer is registered (B2B). */
  async onIssued(tx: Tx, u: AuthUser, invoiceId: string): Promise<QueuedJob | null> {
    const gsp = await this.gsp(tx, u.tenantId);
    const inv = await tx.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { party: { select: { gstin: true } } } });
    return einvoiceRequired(gsp, inv.party.gstin) ? this.enqueueInTx(tx, u, invoiceId, 'GENERATE', gsp) : null;
  }

  /**
   * On cancelling an issued invoice (in its transaction): an IRN is cancelled on the GST portal by a CANCEL job, and
   * only within the window after it was generated (refused after it: a credit note reverses the invoice). An invoice
   * whose IRN was never generated needs none: queued GENERATE jobs are skipped once they see the cancel.
   */
  async onCancel(tx: Tx, u: AuthUser, inv: { id: string; einvoiceStatus: string; irnAt: Date | null }): Promise<QueuedJob | null> {
    const status = inv.einvoiceStatus as EinvoiceStatus;
    if (status === 'GENERATED') {
      const gsp = await this.gsp(tx, u.tenantId);
      const why = inv.irnAt ? irnCancelRefusal(inv.irnAt, new Date(), gsp.irnCancelHours) : null;
      if (why) throw fail('IRN_CANCEL_WINDOW_PASSED', why);
      return this.enqueueInTx(tx, u, inv.id, 'CANCEL', gsp);
    }
    if (status === 'PENDING' || status === 'FAILED') await tx.invoice.update({ where: { id: inv.id }, data: { einvoiceStatus: 'NOT_REQUIRED' } });
    return null;
  }

  /** After the commit: hands the job to the queue. If the queue cannot take it, the job is marked failed (a user can retry). */
  async dispatch(job: QueuedJob | null): Promise<void> {
    if (!job) return;
    try {
      await this.queue.add(job.logId, job.maxAttempts);
    } catch (e) {
      this.log.error(`Queue unavailable for job ${job.logId}: ${(e as Error).message}`);
      await this.finishFailed(job.logId, `Job queue unavailable: ${safeError(e)}`, 0);
    }
  }

  /** A user retries a failed job (dis.einvoice.create): the invoice's rowVersion must match. */
  async retry(u: AuthUser, invoiceId: string, rowVersion: number) {
    const job = await this.prisma.$transaction(async (tx) => {
      const inv = await tx.invoice.findFirstOrThrow({ where: { id: invoiceId, tenantId: u.tenantId } });
      const why = einvoiceRetryRefusal(inv.status, inv.einvoiceStatus as EinvoiceStatus);
      if (why) throw fail('INVALID_STATUS', why);
      const res = await tx.invoice.updateMany({ where: { id: invoiceId, tenantId: u.tenantId, rowVersion }, data: versionBump(u) });
      assertVersionMatched(res.count);
      const gsp = await this.gsp(tx, u.tenantId);
      if (!gsp.enabled || !gsp.provider) throw fail('GSP_NOT_SET', 'Turn on the GSP and choose a provider in Settings first');
      const operation = einvoiceRetryOperation(inv.status, inv.einvoiceStatus as EinvoiceStatus)!;
      await this.audit.log({ tenantId: u.tenantId, userId: u.userId, action: 'EINVOICE_RETRY', entity: EINVOICE_DOC.docType, entityId: invoiceId, before: { einvoiceStatus: inv.einvoiceStatus }, after: { operation } }, tx);
      return this.enqueueInTx(tx, u, invoiceId, operation, gsp);
    });
    await this.dispatch(job);
  }

  /** The jobs of one invoice, newest first (request and response included; they never hold credentials). */
  jobs(tenantId: string, invoiceId: string) {
    return this.prisma.einvoiceLog.findMany({ where: { tenantId, invoiceId }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  // ---------------------------------------------------------------- the job

  /** The invoice in the e-invoice schema shape: seller, buyer, lines, values and, with transport details, the e-way bill part. */
  private async payload(tx: Tx | PrismaService, tenantId: string, invoiceId: string): Promise<EinvoicePayload> {
    const inv = await tx.invoice.findFirstOrThrow({
      where: { id: invoiceId, tenantId },
      include: { party: { select: { gstin: true, name: true, state: { select: { gstStateCode: true } } } }, lines: { include: { hsn: { select: { code: true } } }, orderBy: { seq: 'asc' } } },
    });
    const transport = inv.vehicleNo || inv.transporterGstin || inv.lrNo;
    return {
      Version: '1.1', TranDtls: { TaxSch: 'GST', SupTyp: 'B2B' },
      DocDtls: { Typ: 'INV', No: inv.docNo ?? '', Dt: ymdIn(inv.docDate) },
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
          VehNo: inv.vehicleNo ?? undefined, TransDocNo: inv.lrNo ?? undefined, TransDocDt: inv.lrDate ? ymdIn(inv.lrDate) : undefined,
        },
      } : {}),
    };
  }

  /**
   * Runs one attempt of a job (called by the queue). Returns RETRY when the attempt failed and another may pass,
   * DONE otherwise. Idempotent: a job already finished is not run again; a GENERATE job for an invoice cancelled in
   * the meantime is skipped.
   */
  async process(logId: string, attempt: number): Promise<JobOutcome> {
    const job = await this.prisma.einvoiceLog.findUnique({ where: { id: logId } });
    if (!job || ['SUCCESS', 'SKIPPED', 'FAILED'].includes(job.status)) return 'DONE';
    const { tenantId } = job;
    const inv = await this.prisma.invoice.findFirstOrThrow({ where: { id: job.invoiceId, tenantId } });
    if (job.operation === 'GENERATE' && inv.status !== 'AU') {
      await this.prisma.einvoiceLog.update({ where: { id: logId }, data: { status: 'SKIPPED', error: 'The invoice is no longer issued', finishedAt: new Date() } });
      return 'DONE';
    }
    await this.prisma.einvoiceLog.update({ where: { id: logId }, data: { status: 'RUNNING', attempts: attempt, startedAt: new Date() } });
    const gsp = await this.gsp(this.prisma, tenantId);
    let creds: Awaited<ReturnType<GspCredentialService['load']>> | undefined;
    try {
      creds = await this.creds.load(tenantId, gsp.username);
      const adapter = gspAdapterFor(job.provider);
      if (job.operation === 'GENERATE') {
        const request = await this.payload(this.prisma, tenantId, inv.id);
        await this.prisma.einvoiceLog.update({ where: { id: logId }, data: { request: request as object } });
        const r = await adapter.generateIrn(request, creds);
        let followUp: QueuedJob | null = null;
        await this.prisma.$transaction(async (tx) => {
          const at = { ackDate: new Date(r.ackDate), ewayDate: r.ewayDate ? new Date(r.ewayDate) : null, ewayValidUntil: r.ewayValidUntil ? new Date(r.ewayValidUntil) : null };
          await tx.einvoiceLog.update({ where: { id: logId }, data: { status: 'SUCCESS', response: r.raw as object, error: null, irn: r.irn, ackNo: r.ackNo, signedQr: r.signedQr, ewayNo: r.ewayNo ?? null, ...at, finishedAt: new Date() } });
          await tx.invoice.update({ where: { id: inv.id }, data: { einvoiceStatus: 'GENERATED', irn: r.irn, irnAt: new Date(), ackNo: r.ackNo, signedQr: r.signedQr, ewayNo: r.ewayNo ?? inv.ewayNo, ...at } });
          await this.audit.log({ tenantId, userId: job.queuedBy ?? undefined, action: 'IRN_GENERATED', entity: EINVOICE_DOC.docType, entityId: inv.id, after: { irn: r.irn, ackNo: r.ackNo, ewayNo: r.ewayNo ?? null, logId } }, tx);
          // Cancelled while the GSP was answering: the new IRN is cancelled straight away.
          const now = await tx.invoice.findUniqueOrThrow({ where: { id: inv.id }, select: { status: true } });
          if (now.status === 'CN') followUp = await this.enqueueInTx(tx, { tenantId, userId: job.queuedBy } as AuthUser, inv.id, 'CANCEL', gsp);
        });
        await this.dispatch(followUp);
      } else {
        if (!inv.irn) throw new GspError('The invoice has no IRN to cancel', false);
        const reason = inv.reason ?? 'Cancelled';
        await this.prisma.einvoiceLog.update({ where: { id: logId }, data: { request: { Irn: inv.irn, CnlRsn: '4', CnlRem: reason.slice(0, 100) } } });
        const r = await adapter.cancelIrn(inv.irn, reason, creds);
        await this.prisma.$transaction(async (tx) => {
          await tx.einvoiceLog.update({ where: { id: logId }, data: { status: 'SUCCESS', response: r.raw as object, error: null, irn: inv.irn, finishedAt: new Date() } });
          await tx.invoice.update({ where: { id: inv.id }, data: { einvoiceStatus: 'CANCELLED', irnCancelledAt: new Date(r.cancelDate) } });
          await this.audit.log({ tenantId, userId: job.queuedBy ?? undefined, action: 'IRN_CANCELLED', entity: EINVOICE_DOC.docType, entityId: inv.id, after: { irn: inv.irn, logId } }, tx);
        });
      }
      return 'DONE';
    } catch (e) {
      const message = safeError(e, creds);
      const retryable = e instanceof GspError ? e.retryable : !(e instanceof SecretBoxError);
      if (jobAfterFailure(attempt, job.maxAttempts, retryable) === 'RETRY') {
        await this.prisma.einvoiceLog.update({ where: { id: logId }, data: { status: 'QUEUED', error: message } });
        return 'RETRY';
      }
      await this.finishFailed(logId, message, attempt);
      return 'DONE';
    }
  }

  /** The job failed for good: the invoice stays issued, its e-invoice status FAILED (or CANCEL_FAILED), in the pending-IRN list. */
  private async finishFailed(logId: string, message: string, attempt: number) {
    await this.prisma.$transaction(async (tx) => {
      const job = await tx.einvoiceLog.update({ where: { id: logId }, data: { status: 'FAILED', error: message, finishedAt: new Date(), ...(attempt ? { attempts: attempt } : {}) } });
      const status: EinvoiceStatus = job.operation === 'GENERATE' ? 'FAILED' : 'CANCEL_FAILED';
      await tx.invoice.updateMany({ where: { id: job.invoiceId, tenantId: job.tenantId, einvoiceStatus: job.operation === 'GENERATE' ? 'PENDING' : 'CANCEL_PENDING' }, data: { einvoiceStatus: status } });
      await this.audit.log({ tenantId: job.tenantId, userId: job.queuedBy ?? undefined, action: 'EINVOICE_FAILED', entity: EINVOICE_DOC.docType, entityId: job.invoiceId, after: { operation: job.operation, logId, attempts: job.attempts }, reason: message }, tx);
    });
  }
}

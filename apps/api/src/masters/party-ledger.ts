import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { LedgerGroup } from '@erp/shared';
import { AuditService } from '../common/audit.service';

type Tx = Prisma.TransactionClient;

/** Party types that are customers: their ledger carries what they owe (4a). */
export const LEDGER_PARTY_TYPES = ['CUSTOMER', 'BOTH'] as const;
/** Every party type has a ledger since 4b: a vendor's carries what we owe it. */
const ANY_PARTY_TYPES = ['CUSTOMER', 'VENDOR', 'BOTH'] as const;

/**
 * Each party (customer since 4a, vendor since 4b) has its own ledger (mst_ledger.party_id, one per party, 4a). It is made when the party is
 * approved (master approval on: the approve action; off: every save), and again by any posting that finds it missing
 * (a party imported or approved before this slice). Code: the party's code, or the code with -L, -L2, ... when a ledger
 * already uses it; group: the receivable control ledger's (ASSET when none is mapped). Audited in the caller's
 * transaction.
 */
@Injectable()
export class PartyLedgerService {
  constructor(private audit: AuditService) {}

  async ensure(tx: Tx, tenantId: string, userId: string | null, partyId: string): Promise<string | null> {
    const existing = await tx.ledger.findFirst({ where: { tenantId, partyId }, select: { id: true } });
    if (existing) return existing.id;
    const party = await tx.party.findFirst({ where: { id: partyId, tenantId }, select: { id: true, code: true, name: true, type: true, approvalStatus: true } });
    if (!party || !(ANY_PARTY_TYPES as readonly string[]).includes(party.type) || party.approvalStatus !== 'APPROVED') return null;
    const control = await tx.ledgerMapping.findUnique({ where: { tenantId }, select: { receivableLedger: { select: { group: true } }, payableLedger: { select: { group: true } } } });
    // A vendor's ledger takes the payable control's group (LIABILITY when none); a customer's (or both) the receivable's.
    const group = (party.type === 'VENDOR' ? control?.payableLedger?.group ?? 'LIABILITY' : control?.receivableLedger?.group ?? 'ASSET') as LedgerGroup;
    let code = party.code;
    for (let n = 1; await tx.ledger.findFirst({ where: { tenantId, code }, select: { id: true } }); n++) code = `${party.code}-L${n === 1 ? '' : n}`;
    const row = await tx.ledger.create({
      data: { tenantId, code, name: party.name, group, partyId, approvalStatus: 'APPROVED', enteredBy: userId, createdBy: userId, updatedBy: userId },
    });
    await this.audit.log({ tenantId, userId: userId ?? undefined, action: 'CREATE', entity: 'ledger', entityId: row.id, after: { code, name: party.name, group, partyId }, reason: `Ledger of party ${party.code}` }, tx);
    return row.id;
  }
}

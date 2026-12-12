// Offline LAF for an existing member (reloan / pending), same rules as the web's offline lookup
// (lms components/laf/PublicLAFForm.js: Prepare for Field caches lookup-client mode=all, then the
// lookup searches that cache). Pure functions so they are tested without a phone.

export interface CachedLoan { _id: string; slotNo: number; status: string; loanCycle?: number }
export interface CachedClient {
  _id: string; firstName: string; lastName: string; middleName?: string; birthdate?: string;
  contactNumber?: string; governmentIdType?: string | null; governmentIdNumber?: string | null;
  loans?: CachedLoan[];
}
export interface FoundMember {
  client: CachedClient; clientType: "reloan" | "pending"; loanId: string; slotNo: number; loanCycle: number; needsId: boolean;
}

/** Last name contains the term; optional slot must match one of the member's loans. */
export function searchCached(clients: CachedClient[] | null, lastName: string, slotNo?: string): CachedClient[] {
  const term = lastName.trim().toLowerCase();
  if (!clients || !term) return [];
  return clients.filter((c) =>
    String(c.lastName ?? "").toLowerCase().includes(term) &&
    (!slotNo?.trim() || (c.loans ?? []).some((l) => String(l.slotNo) === slotNo.trim()))
  );
}

/** The web's checks: active -> reloan, completed -> pending; both or neither is refused. */
export function classifyMember(c: CachedClient): FoundMember | { error: string } {
  const loans = c.loans ?? [];
  const active = loans.find((l) => l.status === "active");
  const completed = loans.find((l) => l.status === "completed");
  if (active && completed) return { error: "This member has conflicting loan records (active + completed). An administrator must fix this first." };
  const loan = active ?? completed;
  if (!loan) return { error: "No active or completed loan found for this member. Contact your administrator." };
  // The cache masks the ID number; a masked or missing ID means the ID photos are needed.
  const needsId = !(c.governmentIdType && c.governmentIdNumber);
  return { client: c, clientType: active ? "reloan" : "pending", loanId: loan._id, slotNo: loan.slotNo, loanCycle: loan.loanCycle ?? 0, needsId };
}

/** Fields an existing member must still fill (personal and address come from their record). */
export const EXISTING_REQUIRED: [string, string][] = [
  ["loanPurpose", "Loan purpose"], ["guarantorFirstName", "Guarantor first name"], ["guarantorLastName", "Guarantor last name"],
  ["guarantorRelationship", "Guarantor relationship"], ["guarantorContactNumber", "Guarantor contact"],
];

/** The /v2/laf/sync fields that identify the member (web: existingClientId / existingLoanId). */
export function memberPayload(m: FoundMember) {
  return {
    clientType: m.clientType, existingClientId: m.client._id, existingLoanId: m.loanId,
    firstName: m.client.firstName, lastName: m.client.lastName, middleName: m.client.middleName ?? "",
    birthdate: m.client.birthdate ?? "", contactNumber: m.client.contactNumber ?? "",
  };
}

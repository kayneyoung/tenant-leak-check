export type TenantId = 'tenant-alpha' | 'tenant-beta';
export type ActorId = 'alpha-owner' | 'beta-non-owner';
export type Actor = Readonly<{ id: ActorId; tenantId: TenantId }>;
export type Invoice = {
  id: string;
  tenantId: TenantId;
  description: string;
  amountCents: number;
  status: 'draft' | 'sent';
};
export type ErrorCode = 'UNAUTHENTICATED' | 'FORBIDDEN' | 'INVALID_PAYLOAD' | 'NOT_FOUND';

import { expect } from '@playwright/test';
import { test } from '../../../src/fixtures';
import { pace } from '../../../src/pace';
import { checkoutParams } from '../../../src/warranty-rules';
import { addPart, amountDue, cashPayment, checkout, claimsOf, createClaim, createWorkOrder, getOrder, invoicesOf, json, WorkOrder, PART_PRICE } from '../../../src/warranty-helpers';

test.beforeEach(pace);

// "Warrantor only" checks out ONLY the items under warranty: they move to their own warranty invoice, which is closed.
// Everything else stays on the original invoice, which stays open, so the order stays "InProgress" until the rest is checked out.
// Every new work order has a job ("Job 1") on its original invoice, so that invoice is never empty and stays open even when
// the only part was under warranty.
// These really check orders out and leave work orders behind on the test dealer (accepted).

const open = (invoices: any[]) => invoices.find((i) => i.invoiceStatusId === 'Open');
const warrantyOf = (invoices: any[]) => invoices.find((i) => i.isWarranty);

test.describe.serial('Checkout: bill the warrantor only, when the only part is under warranty', () => {
  // Off by default: a real checkout finalizes an order and uses stock. Run with RUN_CHECKOUT=true when you want these.
  test.skip(process.env.RUN_CHECKOUT !== 'true', 'Real checkouts are switched off. Set RUN_CHECKOUT=true to run them.');

  let wo: WorkOrder;
  let claimId = '';

  test('1. Start with a work order whose only part is covered by a warranty claim', async ({ request }) => {
    wo = await createWorkOrder(request, `AUTOMATION-${Date.now()}`);
    claimId = await createClaim(request, wo, 'WO');
    await addPart(request, wo, claimId);
    const invoice = (await getOrder(request, wo.orderId)).invoices[0];
    expect(invoice.invoiceAmount, 'customer owes nothing').toBe(0);
  });

  test('2. Billing only the warrantor works, and the order stays open because its job is still on the original invoice', async ({ request }) => {
    test.skip(!claimId, 'setup failed');
    const res = await checkout(request, wo.orderId, checkoutParams('WarrantorOnly', [Number(claimId)]));
    const body = await json(res);
    expect(res.status(), JSON.stringify(body).slice(0, 300)).toBe(200);
    expect(body.message).toContain('Order checkout completed successfully');
    expect(body.data.orderStatusId).toBe('InProgress');
  });

  test('3. A closed warranty invoice holds the part; the original invoice is still open, with no parts and nothing to pay', async ({ request }) => {
    test.skip(!claimId, 'setup failed');
    expect((await getOrder(request, wo.orderId)).orderStatusId).toBe('InProgress');
    const invoices = await invoicesOf(request, wo.orderId);
    expect(invoices).toHaveLength(2);
    const warranty = warrantyOf(invoices);
    expect(warranty).toMatchObject({ invoiceStatusId: 'Closed', isWarranty: true });
    expect(warranty.invoiceParts).toHaveLength(1);
    expect(JSON.parse(warranty.invoiceParts[0].moreInfo)).toEqual({ WarrantyClaimId: claimId });
    expect(warranty.payments ?? [], 'the customer paid nothing').toEqual([]);
    const original = open(invoices);
    expect(original, 'the original invoice is still open').toBeTruthy();
    expect(original.isWarranty).toBeFalsy();
    expect(original.invoiceParts ?? []).toHaveLength(0);
    expect(original.invoiceAmount).toBe(0);
  });

  test('4. The claim is still on the work order', async ({ request }) => {
    test.skip(!claimId, 'setup failed');
    expect((await claimsOf(request, wo.orderId)).map((c) => c.warrantyClaimId)).toEqual([claimId]);
  });

  test('5. Billing the warrantor a second time for the same claim is refused', async ({ request }) => {
    test.skip(!claimId, 'setup failed');
    const res = await checkout(request, wo.orderId, checkoutParams('WarrantorOnly', [Number(claimId)]));
    expect([200, 201, 204]).not.toContain(res.status());
  });
});

test.describe.serial('Checkout: bill the warrantor only, then the customer pays for the rest', () => {
  test.skip(process.env.RUN_CHECKOUT !== 'true', 'Real checkouts are switched off. Set RUN_CHECKOUT=true to run them.');

  let wo: WorkOrder;
  let claimId = '';
  let due = 0;   // what the customer owes for the normal part (price plus tax), read before any checkout

  test('1. Start with one part under warranty and one normal part', async ({ request }) => {
    wo = await createWorkOrder(request, `AUTOMATION-${Date.now()}`);
    claimId = await createClaim(request, wo, 'WN');
    await addPart(request, wo, claimId);
    await addPart(request, wo);
    expect((await getOrder(request, wo.orderId)).invoices[0].invoiceAmount, 'the customer owes only for the normal part').toBeCloseTo(PART_PRICE, 2);
    due = await amountDue(request, wo.orderId);
    expect(due, 'the customer owes at least the part price').toBeGreaterThanOrEqual(PART_PRICE);
  });

  test('2. Billing only the warrantor works, and the order stays open for the normal part', async ({ request }) => {
    test.skip(!claimId, 'setup failed');
    const res = await checkout(request, wo.orderId, checkoutParams('WarrantorOnly', [Number(claimId)]));
    const body = await json(res);
    expect(res.status(), JSON.stringify(body).slice(0, 300)).toBe(200);
    expect(body.message).toContain('Order checkout completed successfully');
    expect(body.data.orderStatusId).toBe('InProgress');
  });

  test('3. A closed warranty invoice holds the warranty part; the open invoice still holds the normal part and its price', async ({ request }) => {
    test.skip(!claimId, 'setup failed');
    const invoices = await invoicesOf(request, wo.orderId);
    expect(invoices).toHaveLength(2);
    const warranty = warrantyOf(invoices);
    expect(warranty).toMatchObject({ invoiceStatusId: 'Closed', isWarranty: true });
    expect(warranty.invoiceParts).toHaveLength(1);
    expect(JSON.parse(warranty.invoiceParts[0].moreInfo)).toEqual({ WarrantyClaimId: claimId });
    expect(warranty.payments ?? [], 'the customer paid nothing').toEqual([]);
    const rest = open(invoices);
    expect(rest, 'the original invoice is still open').toBeTruthy();
    expect(rest.invoiceParts).toHaveLength(1);
    expect(rest.invoiceParts[0].moreInfo ?? null, 'the normal part is not under warranty').toBeNull();
    // Before a checkout invoiceAmount leaves tax out (invoiceTaxes is separate); after a warrantor checkout the open invoice's
    // invoiceAmount already includes the tax. Either way the customer still owes the normal part plus its tax.
    expect(rest.invoiceAmount, 'the customer still owes the normal part plus tax').toBeCloseTo(due, 2);
    expect(rest.payments ?? []).toEqual([]);
  });

  test('4. The claim is still on the work order', async ({ request }) => {
    test.skip(!claimId, 'setup failed');
    expect((await claimsOf(request, wo.orderId)).map((c) => c.warrantyClaimId)).toEqual([claimId]);
  });

  test('5. Billing the warrantor a second time for the same claim is refused', async ({ request }) => {
    test.skip(!claimId, 'setup failed');
    const res = await checkout(request, wo.orderId, checkoutParams('WarrantorOnly', [Number(claimId)]));
    expect([200, 201, 204]).not.toContain(res.status());
  });

  test('6. The customer pays cash for the normal part (price plus tax) and the order is finalized with both invoices closed', async ({ request }) => {
    test.skip(!claimId, 'setup failed');
    const res = await checkout(request, wo.orderId, { ...checkoutParams('CustomerOnly', []), paymentAction: 'LeaveAsDeposit', payments: [cashPayment(wo, due)] });
    const body = await json(res);
    expect(res.status(), JSON.stringify(body).slice(0, 300)).toBe(200);
    expect(body.data.orderStatusId).toBe('Finalized');
    const invoices = await invoicesOf(request, wo.orderId);
    expect(invoices).toHaveLength(2);
    expect(invoices.every((i) => i.invoiceStatusId === 'Closed')).toBe(true);
    const customer = invoices.find((i) => !i.isWarranty)!;
    expect(customer.payments.map((p: any) => Math.abs(p.amount))).toEqual([due]);
  });
});

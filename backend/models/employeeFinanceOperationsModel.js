import crypto from "crypto";
import db from "./database.js";
import { sha256, signatureFromDataUrl, storeManualReceipt, storeReceiptPdf, storeSignaturePng } from "../utils/financeReceiptStorage.js";
import { createEmployeeFinanceReceiptPdf, receiptDocumentHash } from "../utils/employeeFinanceReceiptPdf.js";
import { outstandingFeeSummary } from "./employeeFeeObligationsModel.js";

const STAFF_ROLES = new Set(["owner", "manager", "cashier"]);
const REVIEWER_ROLES = new Set(["owner", "manager"]);
const FINANCE_EMPLOYEE_ROLES = new Set(["employee", "manager", "cashier"]);
const PAYMENT_METHODS = new Set([
  "CASH",
  "MOBILE_MONEY",
  "MTN_MOMO",
  "AIRTEL_MONEY",
  "BANK_TRANSFER",
  "OTHER",
]);
const ADVANCE_SETTLEMENT_METHODS = new Set([
  "PAYROLL_DEDUCTION",
  "CASH_REPAYMENT",
  "MTN_MOMO",
  "AIRTEL_MONEY",
  "BANK_TRANSFER",
  "WAIVED",
]);

const financeError = (message, statusCode = 400) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

const positiveAmount = (value, label = "Amount") => {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw financeError(`${label} must be greater than zero`);
  }
  return amount;
};

const receiptNumber = (prefix) =>
  `${prefix}-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(3)
    .toString("hex")
    .toUpperCase()}`;

const assertRole = (role, allowedRoles, message) => {
  if (!allowedRoles.has(String(role || "").toLowerCase())) {
    throw financeError(message, 403);
  }
};

const signatureDeclaration = ({ signatureType, receiptType, amount, employeeName }) => {
  if (signatureType === "APPROVAL") {
    return `I approve this ${receiptType.toLowerCase()} of UGX ${Number(amount || 0).toLocaleString("en-UG")} for ${employeeName}.`;
  }
  return `I acknowledge receiving UGX ${Number(amount || 0).toLocaleString("en-UG")} as an employee ${receiptType.toLowerCase()} under the recorded terms.`;
};

const prepareSignature = async (signatureDataUrl) => {
  const buffer = await signatureFromDataUrl(signatureDataUrl);
  return { signatureUrl: await storeSignaturePng(buffer), signatureHash: sha256(buffer) };
};

const prepareManualReceipt = async (value) => {
  if (!value) return null;
  const match = /^data:(application\/pdf|image\/(?:png|jpeg|webp));base64,([a-z0-9+/=\s]+)$/i.exec(String(value));
  if (!match) throw financeError("Upload a PDF, PNG, JPEG, or WebP manual receipt");
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.length > 8_000_000) throw financeError("The manual receipt is invalid or exceeds 8 MB");
  return { url: await storeManualReceipt(buffer, match[1]), hash: sha256(buffer), mimeType: match[1] };
};

const historicalTimestamp = (value) => {
  const timestamp = new Date(value);
  if (Number.isNaN(timestamp.getTime()) || timestamp > new Date()) throw financeError("Choose a valid past business date and time");
  return timestamp.toISOString();
};

const transactionIdentity = async ({ salonId, sourceType, sourceId }) => {
  const table = sourceType === "ADVANCE" ? "employee_advance_requests" : "employee_payments";
  const amountColumn = "requested_amount";
  const { rows } = await db.query(
    `SELECT t.id, t.employee_id, t.${amountColumn} AS amount, t.manual_receipt_url,
            u.role AS employee_role,
            TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))) AS employee_name
     FROM ${table} t
     JOIN users u ON u.id = t.employee_id AND u.salon_id = t.salon_id
     WHERE t.id = $1 AND t.salon_id = $2`,
    [sourceId, salonId],
  );
  if (!rows[0]) throw financeError("Finance transaction was not found", 404);
  return rows[0];
};

// A legacy advance is evidence from the former automatic-deduction workflow.
// It is retained for history but can never enter the controlled workflow again:
// no acknowledgement, new settlement, waiver, or second deduction is allowed.
// The predicate intentionally mirrors the production cutover SQL.
const assertAdvanceIsMutable = async (client, { salonId, requestId }) => {
  const { rows } = await client.query(
    `SELECT CASE WHEN (
                  source_advance.id IS NOT NULL
                  AND cutover.salon_id IS NOT NULL
                  AND source_advance.advance_date <= cutover.legacy_ends_on
                  AND ar.reason LIKE 'Historical legacy advance #%'
                  AND COALESCE(ar.entry_type, 'CURRENT') <> 'PAST'
                  AND ar.manual_receipt_url IS NULL
                ) OR COALESCE(ar.rejection_reason, '') LIKE 'FINANCE_CLOSEOUT:%'
                  OR EXISTS (
                    SELECT 1
                    FROM employee_advance_settlements closeout_settlement
                    WHERE closeout_settlement.advance_request_id = ar.id
                      AND closeout_settlement.salon_id = ar.salon_id
                      AND closeout_settlement.workflow_status = 'EFFECTIVE'
                      AND closeout_settlement.notes LIKE 'FINANCE_CLOSEOUT:%'
                  )
                 THEN TRUE ELSE FALSE END AS is_historical_closeout
     FROM employee_advance_requests ar
     LEFT JOIN advances source_advance
       ON source_advance.id = ar.advance_id
      AND source_advance.salon_id = ar.salon_id
     LEFT JOIN employee_finance_cutovers cutover
       ON cutover.salon_id = ar.salon_id
     WHERE ar.id = $1 AND ar.salon_id = $2`,
    [requestId, salonId],
  );
  if (rows[0]?.is_historical_closeout) {
    throw financeError(
      "This advance belongs to a completed finance closeout. It is read-only and cannot be settled or acknowledged again.",
      409,
    );
  }
};

const insertSignature = async (client, {
  salonId, receiptId = null, advanceRequestId = null, employeePaymentId = null,
  signerId, signerRole, signatureType, signatureUrl, signatureHash, declaration,
}) => client.query(
  `INSERT INTO employee_finance_receipt_signatures (
     salon_id, receipt_id, advance_request_id, employee_payment_id,
     signer_id, signer_role, signature_type, signature_url, signature_hash, declaration
   ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
  [salonId, receiptId, advanceRequestId, employeePaymentId, signerId, signerRole, signatureType, signatureUrl, signatureHash, declaration],
);

const paymentAvailability = async (client, { salonId, employeeId, periodId }) => {
  let range = null;
  if (periodId) {
    const { rows } = await client.query(
      `SELECT id, start_date::text AS start_date, end_date::text AS end_date
       FROM employee_finance_periods
       WHERE id = $1 AND salon_id = $2`,
      [periodId, salonId],
    );
    if (!rows[0]) throw financeError("Finance period was not found", 404);
    range = rows[0];
  }

  const { rows } = await client.query(
    `SELECT
       COALESCE((
         SELECT SUM(ee.amount)
         FROM employee_earnings ee
         WHERE ee.salon_id = $1
           AND ee.employee_id = $2
           AND ee.voided_at IS NULL
            AND NOT EXISTS (
              SELECT 1 FROM employee_finance_cutovers cutover
              WHERE cutover.salon_id = ee.salon_id
                AND ee.earning_date <= cutover.legacy_ends_on
            )
           AND ($3::date IS NULL OR ee.earning_date >= $3::date)
           AND ($4::date IS NULL OR ee.earning_date <= $4::date)
       ), 0)::numeric AS earned_amount,
       COALESCE((
         SELECT SUM(ep.requested_amount)
         FROM employee_payments ep
         WHERE ep.salon_id = $1
           AND ep.employee_id = $2
           AND ep.workflow_status IN ('DISBURSED', 'ACKNOWLEDGED')
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = ep.salon_id
               AND COALESCE(ep.business_occurred_at, ep.disbursed_at, ep.created_at)::date <= cutover.legacy_ends_on
           )
           AND ($5::bigint IS NULL OR ep.financial_period_id = $5::bigint)
       ), 0)::numeric AS paid_amount,
        COALESCE((
          SELECT SUM(asl.amount)
          FROM employee_advance_settlements asl
          WHERE asl.salon_id = $1
            AND asl.employee_id = $2
            AND asl.settlement_method = 'PAYROLL_DEDUCTION'
            AND asl.workflow_status = 'EFFECTIVE'
            AND NOT EXISTS (
              SELECT 1 FROM employee_finance_cutovers cutover
              WHERE cutover.salon_id = asl.salon_id
                AND asl.settled_at::date <= cutover.legacy_ends_on
            )
            -- Do not let the one-off historical cutover closure reduce a
            -- new workflow's available earnings.
            AND NOT EXISTS (
              SELECT 1
              FROM employee_advance_requests legacy_ar
              LEFT JOIN advances legacy_advance
                ON legacy_advance.id = legacy_ar.advance_id
               AND legacy_advance.salon_id = legacy_ar.salon_id
              LEFT JOIN employee_finance_cutovers legacy_cutover
                ON legacy_cutover.salon_id = legacy_ar.salon_id
              WHERE legacy_ar.id = asl.advance_request_id
                AND legacy_ar.salon_id = asl.salon_id
                AND legacy_advance.id IS NOT NULL
                AND legacy_cutover.salon_id IS NOT NULL
                AND legacy_advance.advance_date <= legacy_cutover.legacy_ends_on
                AND legacy_ar.reason LIKE 'Historical legacy advance #%'
                AND COALESCE(legacy_ar.entry_type, 'CURRENT') <> 'PAST'
                AND legacy_ar.manual_receipt_url IS NULL
            )
        ), 0)::numeric AS payroll_deductions,
       COALESCE((
         SELECT SUM(efs.amount)
         FROM employee_fee_settlements efs
         WHERE efs.salon_id = $1
           AND efs.employee_id = $2
           AND efs.settlement_method = 'PAYROLL_DEDUCTION'
           AND efs.workflow_status = 'EFFECTIVE'
            AND NOT EXISTS (
              SELECT 1 FROM employee_finance_cutovers cutover
              WHERE cutover.salon_id = efs.salon_id
                AND efs.settled_at::date <= cutover.legacy_ends_on
            )
       ), 0)::numeric AS fee_payroll_deductions,
       COALESCE((
         SELECT SUM(GREATEST(
           ar.requested_amount - COALESCE((
             SELECT SUM(asl.amount)
             FROM employee_advance_settlements asl
             WHERE asl.salon_id = ar.salon_id
               AND asl.advance_request_id = ar.id
               AND asl.workflow_status = 'EFFECTIVE'
           ), 0),
           0
         ))
         FROM employee_advance_requests ar
          LEFT JOIN advances source_advance
            ON source_advance.id = ar.advance_id
           AND source_advance.salon_id = ar.salon_id
          LEFT JOIN employee_finance_cutovers cutover
            ON cutover.salon_id = ar.salon_id
         WHERE ar.salon_id = $1
           AND ar.employee_id = $2
           AND ar.workflow_status IN ('DISBURSED', 'ACKNOWLEDGED')
            -- A completed finance cutover closes all earlier advances. They
            -- cannot become available for a new controlled-workflow deduction.
            AND NOT (
              cutover.salon_id IS NOT NULL
              AND COALESCE(ar.disbursed_at, ar.business_occurred_at, ar.created_at)::date <= cutover.legacy_ends_on
            )
       ), 0)::numeric AS advance_outstanding`,
    [
      salonId,
      employeeId,
      range?.start_date || null,
      range?.end_date || null,
      periodId || null,
    ],
  );
  const earned = Number(rows[0].earned_amount || 0);
  const paid = Number(rows[0].paid_amount || 0);
  const payrollDeductions = Number(rows[0].payroll_deductions || 0);
  const feePayrollDeductions = Number(rows[0].fee_payroll_deductions || 0);
  const advanceOutstanding = Number(rows[0].advance_outstanding || 0);
  return {
    earned,
    paid,
    payrollDeductions,
    feePayrollDeductions,
    advanceOutstanding,
    available: Math.max(earned - paid - payrollDeductions - feePayrollDeductions, 0),
  };
};

const mapAdvanceRequest = ({ manual_receipt_url, manual_receipt_hash, ...row }) => ({
  ...row,
  manual_receipt_attached: Boolean(manual_receipt_url),
  requested_amount: Number(row.requested_amount || 0),
  settled_amount: Number(row.settled_amount || 0),
  outstanding_amount: Number(row.outstanding_amount || 0),
  pending_payroll_deductions: Array.isArray(row.pending_payroll_deductions)
    ? row.pending_payroll_deductions.map((item) => ({ ...item, amount: Number(item.amount || 0) }))
    : [],
});

const mapPayment = ({ manual_receipt_url, manual_receipt_hash, ...row }) => ({
  ...row,
  manual_receipt_attached: Boolean(manual_receipt_url),
  requested_amount: Number(row.requested_amount || 0),
});

const listBase = `
  SELECT
    ar.*,
    employee.role AS employee_role,
    TRIM(CONCAT(COALESCE(employee.first_name, ''), ' ', COALESCE(employee.last_name, ''))) AS employee_name,
    TRIM(CONCAT(COALESCE(requester.first_name, ''), ' ', COALESCE(requester.last_name, ''))) AS requested_by_name,
    TRIM(CONCAT(COALESCE(reviewer.first_name, ''), ' ', COALESCE(reviewer.last_name, ''))) AS reviewed_by_name,
    COALESCE((
      SELECT SUM(asl.amount)
      FROM employee_advance_settlements asl
      WHERE asl.advance_request_id = ar.id
        AND asl.salon_id = ar.salon_id
        AND asl.workflow_status = 'EFFECTIVE'
    ), 0)::numeric AS settled_amount,
    GREATEST(ar.requested_amount - COALESCE((
      SELECT SUM(asl.amount)
      FROM employee_advance_settlements asl
      WHERE asl.advance_request_id = ar.id
        AND asl.salon_id = ar.salon_id
        AND asl.workflow_status = 'EFFECTIVE'
    ), 0), 0)::numeric AS outstanding_amount
    , CASE WHEN source_advance.id IS NOT NULL
                 AND cutover.salon_id IS NOT NULL
                 AND source_advance.advance_date <= cutover.legacy_ends_on
                 AND ar.reason LIKE 'Historical legacy advance #%'
                 AND COALESCE(ar.entry_type, 'CURRENT') <> 'PAST'
                 AND ar.manual_receipt_url IS NULL
           THEN TRUE ELSE FALSE END AS is_legacy_historical
    , CASE WHEN source_advance.id IS NOT NULL
                 AND cutover.salon_id IS NOT NULL
                 AND source_advance.advance_date <= cutover.legacy_ends_on
                 AND ar.reason LIKE 'Historical legacy advance #%'
                 AND COALESCE(ar.entry_type, 'CURRENT') <> 'PAST'
                 AND ar.manual_receipt_url IS NULL
                 AND COALESCE((
                   SELECT SUM(effective.amount)
                   FROM employee_advance_settlements effective
                   WHERE effective.advance_request_id = ar.id
                     AND effective.salon_id = ar.salon_id
                     AND effective.workflow_status = 'EFFECTIVE'
                 ), 0) >= ar.requested_amount
           THEN TRUE ELSE FALSE END AS is_legacy_cutover_closed
    , CASE WHEN COALESCE(ar.rejection_reason, '') LIKE 'FINANCE_CLOSEOUT:%'
                 OR EXISTS (
                   SELECT 1
                   FROM employee_advance_settlements closeout_settlement
                   WHERE closeout_settlement.advance_request_id = ar.id
                     AND closeout_settlement.salon_id = ar.salon_id
                     AND closeout_settlement.workflow_status = 'EFFECTIVE'
                     AND closeout_settlement.notes LIKE 'FINANCE_CLOSEOUT:%'
                 )
           THEN TRUE ELSE FALSE END AS is_finance_closeout
    , COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', pending.id,
        'amount', pending.amount,
        'notes', pending.notes,
        'receipt_number', pending.receipt_number,
        'created_at', pending.created_at
      ) ORDER BY pending.created_at ASC)
      FROM employee_advance_settlements pending
      WHERE pending.advance_request_id = ar.id
        AND pending.salon_id = ar.salon_id
        AND pending.settlement_method = 'PAYROLL_DEDUCTION'
        AND pending.workflow_status = 'PENDING_EMPLOYEE_CONSENT'
    ), '[]'::jsonb) AS pending_payroll_deductions
  FROM employee_advance_requests ar
  JOIN users employee ON employee.id = ar.employee_id AND employee.salon_id = ar.salon_id
  JOIN users requester ON requester.id = ar.requested_by AND requester.salon_id = ar.salon_id
  LEFT JOIN users reviewer ON reviewer.id = ar.reviewed_by AND reviewer.salon_id = ar.salon_id
  LEFT JOIN advances source_advance
    ON source_advance.id = ar.advance_id
   AND source_advance.salon_id = ar.salon_id
  LEFT JOIN employee_finance_cutovers cutover
    ON cutover.salon_id = ar.salon_id
`;

export const createAdvanceRequest = async ({
  salonId,
  actorId,
  actorRole,
  employeeId,
  amount,
  reason,
}) => {
  const targetEmployeeId = Number(employeeId || actorId);
  if (!Number.isInteger(targetEmployeeId) || targetEmployeeId <= 0) {
    throw financeError("A valid employee is required");
  }
  if (targetEmployeeId !== Number(actorId)) {
    assertRole(actorRole, STAFF_ROLES, "You may only request an advance for yourself");
  }

  const requestedAmount = positiveAmount(amount, "Advance amount");
  const { rows } = await db.query(
    `INSERT INTO employee_advance_requests (
       salon_id, employee_id, requested_amount, reason, requested_by
     )
     SELECT $1, u.id, $3, $4, $5
     FROM users u
     WHERE u.id = $2
       AND u.salon_id = $1
       AND LOWER(COALESCE(u.role, '')) = ANY($6::text[])
       AND LOWER(COALESCE(u.status, 'active')) = 'active'
     RETURNING *`,
    [salonId, targetEmployeeId, requestedAmount, String(reason || "").trim() || null, actorId, [...FINANCE_EMPLOYEE_ROLES]],
  );
  if (!rows[0]) throw financeError("Choose an active employee, manager, or cashier in this salon", 404);
  return mapAdvanceRequest(rows[0]);
};

export const createPastAdvance = async ({ salonId, actorId, actorRole, employeeId, amount, reason, occurredAt, lateEntryReason, manualReceiptDataUrl }) => {
  assertRole(actorRole, STAFF_ROLES, "Only salon finance staff may record a past advance");
  const targetEmployeeId = Number(employeeId);
  const requestedAmount = positiveAmount(amount, "Advance amount");
  const businessOccurredAt = historicalTimestamp(occurredAt);
  if (!Number.isInteger(targetEmployeeId) || !String(lateEntryReason || "").trim()) throw financeError("Employee and late-entry reason are required");
  const evidence = await prepareManualReceipt(manualReceiptDataUrl);
  const { rows } = await db.query(
    `INSERT INTO employee_advance_requests (
       salon_id, employee_id, requested_amount, reason, requested_by, entry_type,
       business_occurred_at, late_entry_reason, manual_receipt_url, manual_receipt_hash, manual_receipt_mime_type
     )
     SELECT $1, u.id, $3, $4, $5, 'PAST', $6, $7, $8, $9, $10
     FROM users u WHERE u.id = $2 AND u.salon_id = $1
       AND LOWER(COALESCE(u.role, '')) = ANY($11::text[]) AND LOWER(COALESCE(u.status, 'active')) = 'active'
     RETURNING *`,
    [salonId, targetEmployeeId, requestedAmount, String(reason || "").trim() || null, actorId, businessOccurredAt,
      String(lateEntryReason).trim(), evidence?.url || null, evidence?.hash || null, evidence?.mimeType || null, [...FINANCE_EMPLOYEE_ROLES]],
  );
  if (!rows[0]) throw financeError("Choose an active employee, manager, or cashier in this salon", 404);
  return mapAdvanceRequest(rows[0]);
};

export const listAdvanceRequests = async ({ salonId, actorId, actorRole }) => {
  const isStaff = STAFF_ROLES.has(String(actorRole || "").toLowerCase());
  const { rows } = await db.query(
    `${listBase}
     WHERE ar.salon_id = $1
       AND ($2::boolean = TRUE OR ar.employee_id = $3)
     ORDER BY ar.created_at DESC, ar.id DESC`,
    [salonId, isStaff, actorId],
  );
  return rows.map(mapAdvanceRequest);
};

export const getAdvanceRequestManualReceipt = async ({ salonId, requestId }) => {
  const { rows } = await db.query(
    `SELECT manual_receipt_url
     FROM employee_advance_requests
     WHERE id = $1 AND salon_id = $2`,
    [requestId, salonId],
  );
  if (!rows[0]?.manual_receipt_url) throw financeError("A signed paper receipt is not attached", 404);
  return rows[0].manual_receipt_url;
};

export const decideAdvanceRequest = async ({
  salonId,
  actorId,
  actorRole,
  requestId,
  approved,
  rejectionReason,
  signatureDataUrl,
}) => {
  assertRole(actorRole, REVIEWER_ROLES, "Only an owner or manager may review advance requests");
  if (!approved && !String(rejectionReason || "").trim()) {
    throw financeError("A rejection reason is required");
  }
  const identity = await transactionIdentity({ salonId, sourceType: "ADVANCE", sourceId: requestId });
  if (Number(identity.employee_id) === Number(actorId)) {
    throw financeError("You cannot approve your own advance request", 403);
  }
  if (String(identity.employee_role || "").toLowerCase() === "manager"
    && String(actorRole || "").toLowerCase() !== "owner") {
    throw financeError("A manager's advance request must be approved by the owner", 403);
  }
  if (approved && identity.manual_receipt_url) {
    throw financeError("Verify the signed paper receipt instead of adding a digital approval", 409);
  }
  await assertAdvanceIsMutable(db, { salonId, requestId });
  const signature = approved ? await prepareSignature(signatureDataUrl) : null;
  const nextStatus = approved ? "APPROVED" : "REJECTED";
  return db.transaction(async (client) => {
    await assertAdvanceIsMutable(client, { salonId, requestId });
    const { rows } = await client.query(
      `UPDATE employee_advance_requests
     SET workflow_status = $1::varchar,
         reviewed_by = $2,
         reviewed_at = NOW(),
         rejection_reason = CASE WHEN $1::varchar = 'REJECTED' THEN $3::varchar ELSE NULL END,
         updated_at = NOW()
     WHERE id = $4 AND salon_id = $5 AND workflow_status = 'REQUESTED'
       AND ($1::varchar = 'REJECTED' OR manual_receipt_url IS NULL)
     RETURNING *`,
      [nextStatus, actorId, String(rejectionReason || "").trim() || null, requestId, salonId],
    );
    if (!rows[0]) throw financeError("Advance request is unavailable for digital approval; verify its signed paper receipt instead", 409);
    if (signature) {
      await insertSignature(client, {
        salonId,
        advanceRequestId: requestId,
        signerId: actorId,
        signerRole: String(actorRole || "").toLowerCase(),
        signatureType: "APPROVAL",
        ...signature,
        declaration: signatureDeclaration({ signatureType: "APPROVAL", receiptType: "ADVANCE", amount: identity.amount, employeeName: identity.employee_name }),
      });
    }
    return mapAdvanceRequest(rows[0]);
  });
};

export const disburseAdvanceRequest = async ({
  salonId,
  actorId,
  actorRole,
  requestId,
  externalPaymentIntentId = null,
}) => {
  assertRole(actorRole, STAFF_ROLES, "Only salon finance staff may disburse an advance");
  return db.transaction(async (client) => {
    await assertAdvanceIsMutable(client, { salonId, requestId });
    const { rows: requestRows } = await client.query(
      `SELECT * FROM employee_advance_requests
       WHERE id = $1 AND salon_id = $2
       FOR UPDATE`,
      [requestId, salonId],
    );
    const request = requestRows[0];
    if (!request || request.workflow_status !== "APPROVED") {
      throw financeError("Only an approved advance request can be disbursed", 409);
    }

    const { rows: advanceRows } = await client.query(
      `INSERT INTO advances (
         employee_id, amount, description, salon_id,
         advance_date, advance_time, entry_type, backdate_reason, created_at
       ) VALUES (
         $1, $2, $3, $4,
         (COALESCE($5::timestamptz, NOW()) AT TIME ZONE 'Africa/Kampala')::date,
         (COALESCE($5::timestamptz, NOW()) AT TIME ZONE 'Africa/Kampala')::time,
         CASE WHEN $5::timestamptz IS NULL THEN 'current' ELSE 'past' END,
         CASE WHEN $5::timestamptz IS NULL THEN NULL ELSE $6 END, NOW()
       ) RETURNING id`,
      [
        request.employee_id,
        request.requested_amount,
        request.reason || "Approved employee advance request",
        salonId, request.business_occurred_at, request.late_entry_reason,
      ],
    );
    const receipt = receiptNumber("ADV");
    const { rows: updatedRows } = await client.query(
      `UPDATE employee_advance_requests
       SET workflow_status = 'DISBURSED',
           advance_id = $1,
           disbursed_by = $2,
           disbursed_at = COALESCE(business_occurred_at, NOW()),
           acknowledged_by = NULL,
           acknowledged_at = NULL,
           receipt_number = $3,
           external_payment_intent_id = $5,
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [advanceRows[0].id, actorId, receipt, requestId, externalPaymentIntentId],
    );
    await client.query(
      `INSERT INTO employee_finance_receipts (
         salon_id, employee_id, receipt_number, receipt_type,
         advance_request_id, amount, issued_by, issued_at, acknowledged_by, acknowledged_at,
         manual_receipt_url, manual_receipt_hash, manual_receipt_mime_type, manual_receipt_verified_by, manual_receipt_verified_at
       ) VALUES ($1, $2, $3, 'ADVANCE', $4, $5, $6, COALESCE($7::timestamptz, NOW()),
         NULL, NULL, $8, $9, $10, NULL, NULL)`,
      [salonId, request.employee_id, receipt, requestId, request.requested_amount, actorId, request.business_occurred_at,
        request.manual_receipt_url, request.manual_receipt_hash, request.manual_receipt_mime_type],
    );
    return mapAdvanceRequest(updatedRows[0]);
  });
};

export const acknowledgeAdvanceRequest = async ({ salonId, actorId, requestId, signatureDataUrl }) => {
  const identity = await transactionIdentity({ salonId, sourceType: "ADVANCE", sourceId: requestId });
  if (Number(identity.employee_id) !== Number(actorId)) throw financeError("Only the receiving employee may acknowledge this receipt", 403);
  await assertAdvanceIsMutable(db, { salonId, requestId });
  const signature = await prepareSignature(signatureDataUrl);
  const result = await db.transaction(async (client) => {
    await assertAdvanceIsMutable(client, { salonId, requestId });
    const { rows } = await client.query(
      `UPDATE employee_advance_requests
     SET workflow_status = 'ACKNOWLEDGED',
         acknowledged_by = $1,
         acknowledged_at = NOW(),
         updated_at = NOW()
     WHERE id = $2 AND salon_id = $3 AND employee_id = $1
       AND workflow_status = 'DISBURSED'
     RETURNING *`,
      [actorId, requestId, salonId],
    );
    if (!rows[0]) throw financeError("Advance is unavailable for acknowledgement", 409);
    const receiptResult = await client.query(
      `UPDATE employee_finance_receipts
       SET acknowledged_by = $1, acknowledged_at = NOW()
       WHERE salon_id = $2 AND advance_request_id = $3 AND acknowledged_at IS NULL
       RETURNING id`,
      [actorId, salonId, requestId],
    );
    const receipt = receiptResult.rows[0];
    if (!receipt) throw financeError("Advance receipt is unavailable for acknowledgement", 409);
    await insertSignature(client, {
      salonId,
      receiptId: receipt.id,
      advanceRequestId: requestId,
      signerId: actorId,
      signerRole: "employee",
      signatureType: "ACKNOWLEDGEMENT",
      ...signature,
      declaration: signatureDeclaration({ signatureType: "ACKNOWLEDGEMENT", receiptType: "ADVANCE", amount: identity.amount, employeeName: identity.employee_name }),
    });
    return { request: mapAdvanceRequest(rows[0]), receiptId: receipt.id };
  });
  await finaliseReceipt({ salonId, receiptId: result.receiptId });
  return result.request;
};

export const verifyAdvanceManualReceipt = async ({ salonId, actorId, actorRole, requestId }) => {
  assertRole(actorRole, REVIEWER_ROLES, "Only an owner or manager may verify a signed paper receipt");
  return db.transaction(async (client) => {
    await assertAdvanceIsMutable(client, { salonId, requestId });
    const { rows } = await client.query(
      `SELECT ar.*, u.role AS employee_role
       FROM employee_advance_requests ar
       JOIN users u ON u.id = ar.employee_id AND u.salon_id = ar.salon_id
       WHERE ar.id = $1 AND ar.salon_id = $2
       FOR UPDATE`,
      [requestId, salonId],
    );
    const request = rows[0];
    if (!request || !["REQUESTED", "DISBURSED"].includes(request.workflow_status) || !request.manual_receipt_url) {
      throw financeError("This advance has no paper receipt available for verification", 409);
    }
    if (Number(request.employee_id) === Number(actorId)) {
      throw financeError("You cannot verify your own paper receipt", 403);
    }
    if (String(request.employee_role || "").toLowerCase() === "manager"
      && String(actorRole || "").toLowerCase() !== "owner") {
      throw financeError("A manager's paper receipt must be verified by the owner", 403);
    }
    if (request.workflow_status === "REQUESTED") {
      const { rows: advanceRows } = await client.query(
        `INSERT INTO advances (
           employee_id, amount, description, salon_id,
           advance_date, advance_time, entry_type, backdate_reason, created_at
         ) VALUES (
           $1, $2, $3, $4,
           (COALESCE($5::timestamptz, NOW()) AT TIME ZONE 'Africa/Kampala')::date,
           (COALESCE($5::timestamptz, NOW()) AT TIME ZONE 'Africa/Kampala')::time,
           'past', $6, NOW()
         ) RETURNING id`,
        [request.employee_id, request.requested_amount, request.reason || "Historical employee advance", salonId,
          request.business_occurred_at, request.late_entry_reason],
      );
      const receipt = receiptNumber("ADV");
      const { rows: updatedRows } = await client.query(
        `UPDATE employee_advance_requests
         SET workflow_status = 'ACKNOWLEDGED', advance_id = $1,
             reviewed_by = $2, reviewed_at = NOW(), disbursed_by = $2,
             disbursed_at = COALESCE(business_occurred_at, NOW()),
             acknowledged_by = employee_id,
             acknowledged_at = COALESCE(business_occurred_at, NOW()),
             receipt_number = $3, updated_at = NOW()
         WHERE id = $4 AND salon_id = $5 AND workflow_status = 'REQUESTED'
         RETURNING *`,
        [advanceRows[0].id, actorId, receipt, requestId, salonId],
      );
      if (!updatedRows[0]) throw financeError("The advance is unavailable for paper-receipt verification", 409);
      await client.query(
        `INSERT INTO employee_finance_receipts (
           salon_id, employee_id, receipt_number, receipt_type,
           advance_request_id, amount, issued_by, issued_at, acknowledged_by, acknowledged_at,
           manual_receipt_url, manual_receipt_hash, manual_receipt_mime_type, manual_receipt_verified_by, manual_receipt_verified_at
         ) VALUES ($1, $2, $3, 'ADVANCE', $4, $5, $6, COALESCE($7::timestamptz, NOW()),
           $2, COALESCE($7::timestamptz, NOW()), $8, $9, $10, $6, NOW())`,
        [salonId, request.employee_id, receipt, requestId, request.requested_amount, actorId,
          request.business_occurred_at, request.manual_receipt_url, request.manual_receipt_hash, request.manual_receipt_mime_type],
      );
      return mapAdvanceRequest(updatedRows[0]);
    }

    const { rows: updatedRows } = await client.query(
      `UPDATE employee_advance_requests
       SET workflow_status = 'ACKNOWLEDGED', acknowledged_by = employee_id,
           acknowledged_at = COALESCE(business_occurred_at, NOW()), updated_at = NOW()
       WHERE id = $1 AND salon_id = $2 AND workflow_status = 'DISBURSED'
       RETURNING *`,
      [requestId, salonId],
    );
    const receiptResult = await client.query(
      `UPDATE employee_finance_receipts
       SET acknowledged_by = employee_id,
           acknowledged_at = COALESCE(issued_at, NOW()),
           manual_receipt_verified_by = $1,
           manual_receipt_verified_at = NOW()
       WHERE salon_id = $2 AND advance_request_id = $3
         AND manual_receipt_url IS NOT NULL AND acknowledged_at IS NULL
       RETURNING id`,
      [actorId, salonId, requestId],
    );
    if (!receiptResult.rows[0]) throw financeError("The advance receipt is unavailable for verification", 409);
    return mapAdvanceRequest(updatedRows[0]);
  });
};

export const settleAdvanceRequest = async ({
  salonId,
  actorId,
  actorRole,
  requestId,
  amount,
  settlementMethod,
  notes,
  settlementSignatureDataUrl,
  externalPaymentIntentId = null,
}) => {
  assertRole(actorRole, REVIEWER_ROLES, "Only an owner or manager may settle an advance");
  const requestedAmount = positiveAmount(amount, "Settlement amount");
  const method = String(settlementMethod || "").trim().toUpperCase();
  if (!ADVANCE_SETTLEMENT_METHODS.has(method)) {
    throw financeError("Choose payroll deduction, cash repayment, verified external repayment, or waiver");
  }
  if (method === "WAIVED" && String(actorRole || "").toLowerCase() !== "owner") {
    throw financeError("Only the owner may waive an employee advance", 403);
  }
  await assertAdvanceIsMutable(db, { salonId, requestId });
  // Payroll deductions have their own later employee-consent signature. Cash
  // repayments and waivers become effective now, so management must sign the
  // exact settlement before it is recorded.
  const managementSignature = method === "PAYROLL_DEDUCTION"
    ? null
    : await prepareSignature(settlementSignatureDataUrl);

  return db.transaction(async (client) => {
    await assertAdvanceIsMutable(client, { salonId, requestId });
    if (externalPaymentIntentId) {
      const existing = await client.query(
        `SELECT * FROM employee_advance_settlements
          WHERE salon_id = $1 AND external_payment_intent_id = $2`,
        [salonId, externalPaymentIntentId],
      );
      if (existing.rows[0]) return { ...existing.rows[0], amount: Number(existing.rows[0].amount || 0) };
    }
    const { rows: advanceRows } = await client.query(
      `SELECT *
       FROM employee_advance_requests
       WHERE id = $1 AND salon_id = $2
       FOR UPDATE`,
      [requestId, salonId],
    );
    const advance = advanceRows[0];
    if (!advance || !["DISBURSED", "ACKNOWLEDGED"].includes(advance.workflow_status)) {
      throw financeError("Only a disbursed advance can be settled", 409);
    }

    const { rows: settledRows } = await client.query(
      `SELECT COALESCE(SUM(amount), 0)::numeric AS settled_amount
       FROM employee_advance_settlements
       WHERE advance_request_id = $1 AND salon_id = $2
         AND workflow_status = 'EFFECTIVE'`,
      [requestId, salonId],
    );
    const outstanding = Math.max(
      Number(advance.requested_amount) - Number(settledRows[0].settled_amount || 0),
      0,
    );
    if (requestedAmount > outstanding) {
      throw financeError(`Settlement exceeds the outstanding advance of ${outstanding.toLocaleString()} UGX`);
    }

    const receipt = receiptNumber("ADVSET");
    const { rows } = await client.query(
      `INSERT INTO employee_advance_settlements (
         salon_id, advance_request_id, employee_id, amount,
         settlement_method, notes, receipt_number, settled_by, workflow_status,
         settled_by_signature_url, settled_by_signature_hash, settled_by_declaration,
         external_payment_intent_id
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       RETURNING *`,
      [
        salonId,
        requestId,
        advance.employee_id,
        requestedAmount,
        method,
        String(notes || "").trim() || null,
        receipt,
        actorId,
        method === "PAYROLL_DEDUCTION" ? "PENDING_EMPLOYEE_CONSENT" : "EFFECTIVE",
        managementSignature?.signatureUrl || null,
        managementSignature?.signatureHash || null,
        managementSignature
          ? `${String(actorRole || "management").replace(/^./, (letter) => letter.toUpperCase())} confirms that UGX ${requestedAmount.toLocaleString("en-UG")} was ${method === "WAIVED" ? "waived" : ["MTN_MOMO", "AIRTEL_MONEY", "BANK_TRANSFER"].includes(method) ? "received and verified electronically" : "received in cash"} to settle advance ${receipt}.`
          : null,
        externalPaymentIntentId || null,
      ],
    );
    return {
      ...rows[0],
      amount: Number(rows[0].amount || 0),
      requires_employee_consent: method === "PAYROLL_DEDUCTION",
    };
  });
};

export const getAdvanceSettlementEvidence = async ({
  salonId,
  actorId,
  actorRole,
  requestId,
  settlementId,
}) => {
  const { rows } = await db.query(
    `SELECT asl.employee_id, asl.settlement_method,
            asl.employee_consent_signature_url, asl.settled_by_signature_url
     FROM employee_advance_settlements asl
     WHERE asl.id = $1 AND asl.advance_request_id = $2 AND asl.salon_id = $3`,
    [settlementId, requestId, salonId],
  );
  const settlement = rows[0];
  if (!settlement) throw financeError("Advance settlement was not found", 404);
  const isStaff = STAFF_ROLES.has(String(actorRole || "").toLowerCase());
  if (!isStaff && Number(settlement.employee_id) !== Number(actorId)) {
    throw financeError("You are not allowed to view this settlement evidence", 403);
  }
  const reference = settlement.settlement_method === "PAYROLL_DEDUCTION"
    ? settlement.employee_consent_signature_url
    : settlement.settled_by_signature_url;
  if (!reference) throw financeError("Signed settlement evidence is not available", 404);
  return reference;
};

// Settlements are ledger records rather than ordinary payment/advance receipts,
// but they still need the same auditable context when someone opens them.
// Keep the private signature reference out of this response; the dedicated
// evidence endpoint authorizes and streams it separately.
export const getAdvanceSettlementReceiptDetail = async ({
  salonId,
  actorId,
  actorRole,
  requestId,
  settlementId,
}) => {
  const { rows } = await db.query(
    `SELECT
       asl.id, asl.advance_request_id, asl.employee_id, asl.amount,
       asl.settlement_method, asl.workflow_status, asl.notes, asl.receipt_number,
       asl.settled_at, asl.created_at,
       asl.employee_consented_at, asl.employee_consent_declaration,
       asl.employee_consent_signature_url,
       asl.settled_by_declaration, asl.settled_by_signature_url,
       ar.reason AS advance_reason, ar.receipt_number AS advance_receipt_number,
       TRIM(CONCAT(COALESCE(employee.first_name, ''), ' ', COALESCE(employee.last_name, ''))) AS employee_name,
       employee.role AS employee_role,
       TRIM(CONCAT(COALESCE(settler.first_name, ''), ' ', COALESCE(settler.last_name, ''))) AS settled_by_name,
       settler.role AS settled_by_role,
       TRIM(CONCAT(COALESCE(consenter.first_name, ''), ' ', COALESCE(consenter.last_name, ''))) AS consented_by_name,
       consenter.role AS consented_by_role
     FROM employee_advance_settlements asl
     JOIN employee_advance_requests ar
       ON ar.id = asl.advance_request_id AND ar.salon_id = asl.salon_id
     JOIN users employee ON employee.id = asl.employee_id AND employee.salon_id = asl.salon_id
     JOIN users settler ON settler.id = asl.settled_by AND settler.salon_id = asl.salon_id
     LEFT JOIN users consenter ON consenter.id = asl.employee_consented_by AND consenter.salon_id = asl.salon_id
     WHERE asl.id = $1
       AND asl.advance_request_id = $2
       AND asl.salon_id = $3`,
    [settlementId, requestId, salonId],
  );
  const settlement = rows[0];
  if (!settlement) throw financeError("Advance settlement was not found", 404);

  const isStaff = STAFF_ROLES.has(String(actorRole || "").toLowerCase());
  if (!isStaff && Number(settlement.employee_id) !== Number(actorId)) {
    throw financeError("You are not allowed to view this settlement record", 403);
  }

  const employeeConsent = settlement.settlement_method === "PAYROLL_DEDUCTION";
  return {
    id: settlement.id,
    advance_request_id: settlement.advance_request_id,
    receipt_number: settlement.receipt_number,
    amount: Number(settlement.amount || 0),
    settlement_method: settlement.settlement_method,
    workflow_status: settlement.workflow_status,
    notes: settlement.notes,
    settled_at: settlement.settled_at,
    created_at: settlement.created_at,
    advance_reason: settlement.advance_reason,
    advance_receipt_number: settlement.advance_receipt_number,
    employee_name: settlement.employee_name,
    employee_role: settlement.employee_role,
    settled_by_name: settlement.settled_by_name,
    settled_by_role: settlement.settled_by_role,
    consented_by_name: settlement.consented_by_name,
    consented_by_role: settlement.consented_by_role,
    evidence_kind: employeeConsent ? "EMPLOYEE_CONSENT" : "MANAGEMENT_ATTESTATION",
    evidence_available: employeeConsent
      ? Boolean(settlement.employee_consent_signature_url)
      : Boolean(settlement.settled_by_signature_url),
    evidence_signed_at: employeeConsent ? settlement.employee_consented_at : settlement.settled_at,
    declaration: employeeConsent
      ? settlement.employee_consent_declaration
      : settlement.settled_by_declaration,
  };
};

export const acknowledgeAdvanceSettlement = async ({
  salonId,
  actorId,
  requestId,
  settlementId,
  signatureDataUrl,
}) => {
  await assertAdvanceIsMutable(db, { salonId, requestId });
  const signature = await prepareSignature(signatureDataUrl);
  return db.transaction(async (client) => {
    await assertAdvanceIsMutable(client, { salonId, requestId });
    const { rows: settlementRows } = await client.query(
      `SELECT asl.*, ar.workflow_status AS advance_workflow_status,
              TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))) AS employee_name
       FROM employee_advance_settlements asl
       JOIN employee_advance_requests ar
         ON ar.id = asl.advance_request_id AND ar.salon_id = asl.salon_id
       JOIN users u ON u.id = asl.employee_id AND u.salon_id = asl.salon_id
       WHERE asl.id = $1
         AND asl.advance_request_id = $2
         AND asl.salon_id = $3
       FOR UPDATE`,
      [settlementId, requestId, salonId],
    );
    const settlement = settlementRows[0];
    if (!settlement || Number(settlement.employee_id) !== Number(actorId)) {
      throw financeError("Only the receiving employee may consent to this payroll deduction", 403);
    }
    if (settlement.settlement_method !== "PAYROLL_DEDUCTION"
      || settlement.workflow_status !== "PENDING_EMPLOYEE_CONSENT") {
      throw financeError("This payroll deduction is unavailable for employee consent", 409);
    }
    if (!["DISBURSED", "ACKNOWLEDGED"].includes(settlement.advance_workflow_status)) {
      throw financeError("The linked advance is unavailable for settlement", 409);
    }

    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `employee-payroll-deduction:${salonId}:${settlement.employee_id}`,
    ]);

    const availability = await paymentAvailability(client, {
      salonId,
      employeeId: settlement.employee_id,
      periodId: null,
    });
    if (Number(settlement.amount) > availability.available) {
      throw financeError(`Deduction exceeds available earnings of ${availability.available.toLocaleString()} UGX`);
    }

    const { rows: outstandingRows } = await client.query(
      `SELECT GREATEST(ar.requested_amount - COALESCE(SUM(effective.amount), 0), 0)::numeric AS outstanding_amount
       FROM employee_advance_requests ar
       LEFT JOIN employee_advance_settlements effective
         ON effective.advance_request_id = ar.id
        AND effective.salon_id = ar.salon_id
        AND effective.workflow_status = 'EFFECTIVE'
       WHERE ar.id = $1 AND ar.salon_id = $2
       GROUP BY ar.requested_amount`,
      [requestId, salonId],
    );
    const outstanding = Number(outstandingRows[0]?.outstanding_amount || 0);
    if (Number(settlement.amount) > outstanding) {
      throw financeError(`Deduction exceeds the outstanding advance of ${outstanding.toLocaleString()} UGX`);
    }

    const declaration = `I agree that UGX ${Number(settlement.amount).toLocaleString("en-UG")} will be deducted from my earned salary to settle advance ${settlement.receipt_number}.`;
    const { rows } = await client.query(
      `UPDATE employee_advance_settlements
       SET workflow_status = 'EFFECTIVE',
           employee_consented_by = $1,
           employee_consented_at = NOW(),
           employee_consent_signature_url = $2,
           employee_consent_signature_hash = $3,
           employee_consent_declaration = $4
       WHERE id = $5
         AND salon_id = $6
         AND workflow_status = 'PENDING_EMPLOYEE_CONSENT'
       RETURNING *`,
      [actorId, signature.signatureUrl, signature.signatureHash, declaration, settlementId, salonId],
    );
    if (!rows[0]) throw financeError("This payroll deduction was already processed", 409);
    return { ...rows[0], amount: Number(rows[0].amount || 0) };
  });
};

const paymentBase = `
  SELECT
    ep.*,
    (COALESCE(ep.notes, '') LIKE 'FINANCE_CLOSEOUT:%') AS is_finance_closeout,
    employee.role AS employee_role,
    efp.name AS period_name,
    efp.start_date::text AS period_start_date,
    efp.end_date::text AS period_end_date,
    TRIM(CONCAT(COALESCE(employee.first_name, ''), ' ', COALESCE(employee.last_name, ''))) AS employee_name,
    TRIM(CONCAT(COALESCE(requester.first_name, ''), ' ', COALESCE(requester.last_name, ''))) AS requested_by_name
  FROM employee_payments ep
  JOIN users employee ON employee.id = ep.employee_id AND employee.salon_id = ep.salon_id
  JOIN users requester ON requester.id = ep.requested_by AND requester.salon_id = ep.salon_id
  LEFT JOIN employee_finance_periods efp ON efp.id = ep.financial_period_id AND efp.salon_id = ep.salon_id
`;

export const createEmployeePayment = async ({
  salonId,
  actorId,
  actorRole,
  employeeId,
  periodId,
  amount,
  paymentMethod,
  paymentReference,
  notes,
}) => {
  assertRole(actorRole, STAFF_ROLES, "Only salon finance staff may prepare a payment");
  const targetEmployeeId = Number(employeeId);
  if (!Number.isInteger(targetEmployeeId) || targetEmployeeId <= 0) {
    throw financeError("A valid employee is required");
  }
  const requestedAmount = positiveAmount(amount, "Payment amount");
  const method = String(paymentMethod || "CASH").trim().toUpperCase();
  if (!PAYMENT_METHODS.has(method)) throw financeError("Invalid payment method");

  return db.transaction(async (client) => {
    const { rows: employeeRows } = await client.query(
      `SELECT id
       FROM users
       WHERE id = $1
         AND salon_id = $2
         AND LOWER(COALESCE(role, '')) = ANY($3::text[])
         AND LOWER(COALESCE(status, 'active')) = 'active'
       FOR KEY SHARE`,
      [targetEmployeeId, salonId, [...FINANCE_EMPLOYEE_ROLES]],
    );
    if (!employeeRows[0]) throw financeError("Choose an active employee, manager, or cashier in this salon", 404);
    const availability = await paymentAvailability(client, {
      salonId,
      employeeId: targetEmployeeId,
      periodId: periodId ? Number(periodId) : null,
    });
    const outstandingFees = await outstandingFeeSummary(client, { salonId, employeeId: targetEmployeeId });
    if (outstandingFees > 0) {
      throw financeError(`Settle the employee's outstanding fees of ${outstandingFees.toLocaleString()} UGX before preparing a payment`, 409);
    }
    if (requestedAmount > availability.available) {
      throw financeError(
        `Payment exceeds available earnings of ${availability.available.toLocaleString()} UGX`,
      );
    }
    const { rows } = await client.query(
      `INSERT INTO employee_payments (
         salon_id, employee_id, financial_period_id, requested_amount,
         payment_method, payment_reference, notes, requested_by
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        salonId,
        targetEmployeeId,
        periodId ? Number(periodId) : null,
        requestedAmount,
        method,
        String(paymentReference || "").trim() || null,
        String(notes || "").trim() || null,
        actorId,
      ],
    );
    return mapPayment(rows[0]);
  });
};

export const createPastEmployeePayment = async ({ salonId, actorId, actorRole, employeeId, amount, paymentMethod, paymentReference, notes, occurredAt, lateEntryReason, manualReceiptDataUrl }) => {
  assertRole(actorRole, STAFF_ROLES, "Only salon finance staff may record a past payment");
  const targetEmployeeId = Number(employeeId);
  const requestedAmount = positiveAmount(amount, "Payment amount");
  const businessOccurredAt = historicalTimestamp(occurredAt);
  const method = String(paymentMethod || "CASH").trim().toUpperCase();
  if (!PAYMENT_METHODS.has(method)) throw financeError("Invalid payment method");
  if (!Number.isInteger(targetEmployeeId) || !String(lateEntryReason || "").trim()) throw financeError("Employee and late-entry reason are required");
  const evidence = await prepareManualReceipt(manualReceiptDataUrl);
  return db.transaction(async (client) => {
    const availability = await paymentAvailability(client, { salonId, employeeId: targetEmployeeId, periodId: null });
    const outstandingFees = await outstandingFeeSummary(client, { salonId, employeeId: targetEmployeeId });
    if (outstandingFees > 0) throw financeError(`Settle the employee's outstanding fees of ${outstandingFees.toLocaleString()} UGX before preparing a payment`, 409);
    if (requestedAmount > availability.available) throw financeError(`Payment exceeds available earnings of ${availability.available.toLocaleString()} UGX`);
    const { rows } = await client.query(
      `INSERT INTO employee_payments (
         salon_id, employee_id, requested_amount, payment_method, payment_reference, notes, requested_by,
         entry_type, business_occurred_at, late_entry_reason, manual_receipt_url, manual_receipt_hash, manual_receipt_mime_type
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,'PAST',$8,$9,$10,$11,$12) RETURNING *`,
      [salonId, targetEmployeeId, requestedAmount, method, String(paymentReference || "").trim() || null,
        String(notes || "").trim() || null, actorId, businessOccurredAt, String(lateEntryReason).trim(),
        evidence?.url || null, evidence?.hash || null, evidence?.mimeType || null],
    );
    return mapPayment(rows[0]);
  });
};

export const listEmployeePayments = async ({ salonId, actorId, actorRole }) => {
  const isStaff = STAFF_ROLES.has(String(actorRole || "").toLowerCase());
  const { rows } = await db.query(
    `${paymentBase}
     WHERE ep.salon_id = $1
       AND ($2::boolean = TRUE OR ep.employee_id = $3)
     ORDER BY ep.created_at DESC, ep.id DESC`,
    [salonId, isStaff, actorId],
  );
  return rows.map(mapPayment);
};

export const getEmployeePaymentManualReceipt = async ({ salonId, paymentId }) => {
  const { rows } = await db.query(
    `SELECT manual_receipt_url
     FROM employee_payments
     WHERE id = $1 AND salon_id = $2`,
    [paymentId, salonId],
  );
  if (!rows[0]?.manual_receipt_url) throw financeError("A signed paper receipt is not attached", 404);
  return rows[0].manual_receipt_url;
};

export const decideEmployeePayment = async ({
  salonId,
  actorId,
  actorRole,
  paymentId,
  approved,
  rejectionReason,
  signatureDataUrl,
}) => {
  assertRole(actorRole, REVIEWER_ROLES, "Only an owner or manager may review payments");
  if (!approved && !String(rejectionReason || "").trim()) {
    throw financeError("A rejection reason is required");
  }
  const identity = await transactionIdentity({ salonId, sourceType: "PAYMENT", sourceId: paymentId });
  if (Number(identity.employee_id) === Number(actorId)) {
    throw financeError("You cannot approve your own payment request", 403);
  }
  if (approved && identity.manual_receipt_url) {
    throw financeError("Verify the signed paper receipt instead of adding a digital approval", 409);
  }
  const signature = approved ? await prepareSignature(signatureDataUrl) : null;
  return db.transaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE employee_payments
     SET workflow_status = $1::varchar,
         approved_by = $2,
         approved_at = NOW(),
         rejection_reason = CASE WHEN $1::varchar = 'REJECTED' THEN $3::varchar ELSE NULL END,
         updated_at = NOW()
     WHERE id = $4 AND salon_id = $5 AND workflow_status = 'REQUESTED'
       AND ($1::varchar = 'REJECTED' OR manual_receipt_url IS NULL)
     RETURNING *`,
      [approved ? "APPROVED" : "REJECTED", actorId, String(rejectionReason || "").trim() || null, paymentId, salonId],
    );
    if (!rows[0]) throw financeError("Payment is unavailable for digital approval; verify its signed paper receipt instead", 409);
    if (signature) {
      await insertSignature(client, {
        salonId,
        employeePaymentId: paymentId,
        signerId: actorId,
        signerRole: String(actorRole || "").toLowerCase(),
        signatureType: "APPROVAL",
        ...signature,
        declaration: signatureDeclaration({ signatureType: "APPROVAL", receiptType: "PAYMENT", amount: identity.amount, employeeName: identity.employee_name }),
      });
    }
    return mapPayment(rows[0]);
  });
};

export const disburseEmployeePayment = async ({ salonId, actorId, actorRole, paymentId, externalPaymentIntentId = null }) => {
  assertRole(actorRole, STAFF_ROLES, "Only salon finance staff may disburse a payment");
  return db.transaction(async (client) => {
    const { rows: paymentRows } = await client.query(
      `SELECT * FROM employee_payments
       WHERE id = $1 AND salon_id = $2
       FOR UPDATE`,
      [paymentId, salonId],
    );
    const payment = paymentRows[0];
    if (!payment || payment.workflow_status !== "APPROVED") {
      throw financeError("Only an approved payment can be disbursed", 409);
    }
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `employee-payment:${salonId}:${payment.employee_id}:${payment.financial_period_id || "all"}`,
    ]);
    const availability = await paymentAvailability(client, {
      salonId,
      employeeId: payment.employee_id,
      periodId: payment.financial_period_id,
    });
    if (Number(payment.requested_amount) > availability.available) {
      throw financeError("Payment now exceeds available earnings and needs a new review", 409);
    }
    const receipt = receiptNumber("PAY");
    const { rows: updatedRows } = await client.query(
      `UPDATE employee_payments
       SET workflow_status = 'DISBURSED',
           disbursed_by = $1,
           disbursed_at = COALESCE(business_occurred_at, NOW()),
           acknowledged_by = NULL,
           acknowledged_at = NULL,
           receipt_number = $2,
           external_payment_intent_id = $4,
           updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [actorId, receipt, paymentId, externalPaymentIntentId],
    );
    await client.query(
      `INSERT INTO employee_finance_receipts (
         salon_id, employee_id, receipt_number, receipt_type,
         employee_payment_id, amount, issued_by, issued_at, acknowledged_by, acknowledged_at,
         manual_receipt_url, manual_receipt_hash, manual_receipt_mime_type, manual_receipt_verified_by, manual_receipt_verified_at
       ) VALUES ($1, $2, $3, 'PAYMENT', $4, $5, $6, COALESCE($7::timestamptz, NOW()),
         NULL, NULL, $8, $9, $10, NULL, NULL)`,
      [salonId, payment.employee_id, receipt, paymentId, payment.requested_amount, actorId, payment.business_occurred_at,
        payment.manual_receipt_url, payment.manual_receipt_hash, payment.manual_receipt_mime_type],
    );
    return mapPayment(updatedRows[0]);
  });
};

export const acknowledgeEmployeePayment = async ({ salonId, actorId, paymentId, signatureDataUrl }) => {
  const identity = await transactionIdentity({ salonId, sourceType: "PAYMENT", sourceId: paymentId });
  if (Number(identity.employee_id) !== Number(actorId)) throw financeError("Only the receiving employee may acknowledge this receipt", 403);
  const signature = await prepareSignature(signatureDataUrl);
  const result = await db.transaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE employee_payments
     SET workflow_status = 'ACKNOWLEDGED',
         acknowledged_by = $1,
         acknowledged_at = NOW(),
         updated_at = NOW()
     WHERE id = $2 AND salon_id = $3 AND employee_id = $1
       AND workflow_status = 'DISBURSED'
     RETURNING *`,
      [actorId, paymentId, salonId],
    );
    if (!rows[0]) throw financeError("Payment is unavailable for acknowledgement", 409);
    const receiptResult = await client.query(
      `UPDATE employee_finance_receipts
       SET acknowledged_by = $1, acknowledged_at = NOW()
       WHERE salon_id = $2 AND employee_payment_id = $3 AND acknowledged_at IS NULL
       RETURNING id`,
      [actorId, salonId, paymentId],
    );
    const receipt = receiptResult.rows[0];
    if (!receipt) throw financeError("Payment receipt is unavailable for acknowledgement", 409);
    await insertSignature(client, {
      salonId,
      receiptId: receipt.id,
      employeePaymentId: paymentId,
      signerId: actorId,
      signerRole: "employee",
      signatureType: "ACKNOWLEDGEMENT",
      ...signature,
      declaration: signatureDeclaration({ signatureType: "ACKNOWLEDGEMENT", receiptType: "PAYMENT", amount: identity.amount, employeeName: identity.employee_name }),
    });
    return { payment: mapPayment(rows[0]), receiptId: receipt.id };
  });
  await finaliseReceipt({ salonId, receiptId: result.receiptId });
  return result.payment;
};

export const verifyPaymentManualReceipt = async ({ salonId, actorId, actorRole, paymentId }) => {
  assertRole(actorRole, REVIEWER_ROLES, "Only an owner or manager may verify a signed paper receipt");
  return db.transaction(async (client) => {
    const { rows } = await client.query(
      `SELECT ep.*, u.role AS employee_role
       FROM employee_payments ep
       JOIN users u ON u.id = ep.employee_id AND u.salon_id = ep.salon_id
       WHERE ep.id = $1 AND ep.salon_id = $2
       FOR UPDATE`,
      [paymentId, salonId],
    );
    const payment = rows[0];
    if (!payment || !["REQUESTED", "DISBURSED"].includes(payment.workflow_status) || !payment.manual_receipt_url) {
      throw financeError("This payment has no paper receipt available for verification", 409);
    }
    if (Number(payment.employee_id) === Number(actorId)) {
      throw financeError("You cannot verify your own paper receipt", 403);
    }
    if (String(payment.employee_role || "").toLowerCase() === "manager"
      && String(actorRole || "").toLowerCase() !== "owner") {
      throw financeError("A manager's paper receipt must be verified by the owner", 403);
    }
    if (payment.workflow_status === "REQUESTED") {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
        `employee-payment:${salonId}:${payment.employee_id}:all`,
      ]);
      const availability = await paymentAvailability(client, {
        salonId,
        employeeId: payment.employee_id,
        periodId: payment.financial_period_id,
      });
      if (Number(payment.requested_amount) > availability.available) {
        throw financeError("Payment now exceeds available earnings and needs management review", 409);
      }
      const receipt = receiptNumber("PAY");
      const { rows: updatedRows } = await client.query(
        `UPDATE employee_payments
         SET workflow_status = 'ACKNOWLEDGED', approved_by = $1, approved_at = NOW(),
             disbursed_by = $1, disbursed_at = COALESCE(business_occurred_at, NOW()),
             acknowledged_by = employee_id,
             acknowledged_at = COALESCE(business_occurred_at, NOW()),
             receipt_number = $2, updated_at = NOW()
         WHERE id = $3 AND salon_id = $4 AND workflow_status = 'REQUESTED'
         RETURNING *`,
        [actorId, receipt, paymentId, salonId],
      );
      if (!updatedRows[0]) throw financeError("The payment is unavailable for paper-receipt verification", 409);
      await client.query(
        `INSERT INTO employee_finance_receipts (
           salon_id, employee_id, receipt_number, receipt_type,
           employee_payment_id, amount, issued_by, issued_at, acknowledged_by, acknowledged_at,
           manual_receipt_url, manual_receipt_hash, manual_receipt_mime_type, manual_receipt_verified_by, manual_receipt_verified_at
         ) VALUES ($1, $2, $3, 'PAYMENT', $4, $5, $6, COALESCE($7::timestamptz, NOW()),
           $2, COALESCE($7::timestamptz, NOW()), $8, $9, $10, $6, NOW())`,
        [salonId, payment.employee_id, receipt, paymentId, payment.requested_amount, actorId,
          payment.business_occurred_at, payment.manual_receipt_url, payment.manual_receipt_hash, payment.manual_receipt_mime_type],
      );
      return mapPayment(updatedRows[0]);
    }

    const { rows: updatedRows } = await client.query(
      `UPDATE employee_payments
       SET workflow_status = 'ACKNOWLEDGED', acknowledged_by = employee_id,
           acknowledged_at = COALESCE(business_occurred_at, NOW()), updated_at = NOW()
       WHERE id = $1 AND salon_id = $2 AND workflow_status = 'DISBURSED'
       RETURNING *`,
      [paymentId, salonId],
    );
    const receiptResult = await client.query(
      `UPDATE employee_finance_receipts
       SET acknowledged_by = employee_id,
           acknowledged_at = COALESCE(issued_at, NOW()),
           manual_receipt_verified_by = $1,
           manual_receipt_verified_at = NOW()
       WHERE salon_id = $2 AND employee_payment_id = $3
         AND manual_receipt_url IS NOT NULL AND acknowledged_at IS NULL
       RETURNING id`,
      [actorId, salonId, paymentId],
    );
    if (!receiptResult.rows[0]) throw financeError("The payment receipt is unavailable for verification", 409);
    return mapPayment(updatedRows[0]);
  });
};

const loadReceiptDetail = async ({ salonId, receiptId }) => {
  const { rows } = await db.query(
    `SELECT
       r.id, r.salon_id, r.employee_id, r.receipt_number, r.receipt_type,
       r.amount, r.issued_at, r.acknowledged_at, r.pdf_url, r.document_hash, r.manual_receipt_url, r.manual_receipt_mime_type,
       r.finalized_at, r.document_version, r.advance_request_id, r.employee_payment_id,
       s.name AS salon_name, s.phone AS salon_phone, s.email AS salon_email,
       TRIM(CONCAT(COALESCE(employee.first_name, ''), ' ', COALESCE(employee.last_name, ''))) AS employee_name,
       TRIM(CONCAT(COALESCE(issuer.first_name, ''), ' ', COALESCE(issuer.last_name, ''))) AS issued_by_name,
       COALESCE(ar.reason, ep.notes) AS notes_or_reason,
       ar.reason AS reason,
       ar.disbursed_at AS advance_disbursed_at,
       ep.disbursed_at AS payment_disbursed_at,
       ep.payment_method, ep.payment_reference,
       TRIM(CONCAT(COALESCE(disburser_advance.first_name, disburser_payment.first_name, ''), ' ', COALESCE(disburser_advance.last_name, disburser_payment.last_name, ''))) AS disbursed_by_name
     FROM employee_finance_receipts r
     JOIN salons s ON s.id = r.salon_id
     JOIN users employee ON employee.id = r.employee_id AND employee.salon_id = r.salon_id
     LEFT JOIN users issuer ON issuer.id = r.issued_by AND issuer.salon_id = r.salon_id
     LEFT JOIN employee_advance_requests ar ON ar.id = r.advance_request_id AND ar.salon_id = r.salon_id
     LEFT JOIN employee_payments ep ON ep.id = r.employee_payment_id AND ep.salon_id = r.salon_id
     LEFT JOIN users disburser_advance ON disburser_advance.id = ar.disbursed_by AND disburser_advance.salon_id = r.salon_id
     LEFT JOIN users disburser_payment ON disburser_payment.id = ep.disbursed_by AND disburser_payment.salon_id = r.salon_id
     WHERE r.id = $1 AND r.salon_id = $2`,
    [receiptId, salonId],
  );
  const receipt = rows[0];
  if (!receipt) throw financeError("Receipt was not found", 404);
  const signatureResult = await db.query(
    `SELECT rs.id, rs.signature_type, rs.signature_url, rs.signature_hash,
            rs.declaration, rs.signed_at, rs.signer_role,
            TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))) AS signer_name
     FROM employee_finance_receipt_signatures rs
     JOIN users u ON u.id = rs.signer_id AND u.salon_id = rs.salon_id
     WHERE rs.salon_id = $1
       AND (rs.receipt_id = $2 OR (rs.receipt_id IS NULL AND (
         rs.advance_request_id = $3 OR rs.employee_payment_id = $4
       )))
     ORDER BY rs.signed_at ASC, rs.id ASC`,
    [salonId, receiptId, receipt.advance_request_id, receipt.employee_payment_id],
  );
  return {
    receipt: { ...receipt, amount: Number(receipt.amount || 0) },
    salon: { name: receipt.salon_name, phone: receipt.salon_phone, email: receipt.salon_email },
    transaction: {
      employee_name: receipt.employee_name,
      reason: receipt.reason,
      notes: receipt.notes_or_reason,
      payment_method: receipt.payment_method || "CASH",
      payment_reference: receipt.payment_reference,
      disbursed_at: receipt.advance_disbursed_at || receipt.payment_disbursed_at || receipt.issued_at,
      disbursed_by_name: receipt.disbursed_by_name,
      issued_by_name: receipt.issued_by_name,
    },
    signatures: signatureResult.rows,
  };
};

const finaliseReceipt = async ({ salonId, receiptId }) => {
  const existing = await loadReceiptDetail({ salonId, receiptId });
  if (existing.receipt.pdf_url) return existing;
  const hasApproval = existing.signatures.some((item) => item.signature_type === "APPROVAL");
  const hasAcknowledgement = existing.signatures.some((item) => item.signature_type === "ACKNOWLEDGEMENT");
  if (!hasApproval || !hasAcknowledgement) {
    // Receipts issued before signature evidence existed remain historically
    // correct, but must never be represented as newly signed documents.
    return existing;
  }
  const pdf = await createEmployeeFinanceReceiptPdf(existing);
  const hash = receiptDocumentHash(pdf);
  const pdfUrl = await storeReceiptPdf(pdf);
  const { rows } = await db.query(
    `UPDATE employee_finance_receipts
     SET pdf_url = $1, document_hash = $2, finalized_at = NOW()
     WHERE id = $3 AND salon_id = $4 AND pdf_url IS NULL
     RETURNING id`,
    [pdfUrl, hash, receiptId, salonId],
  );
  if (!rows[0]) return loadReceiptDetail({ salonId, receiptId });
  return loadReceiptDetail({ salonId, receiptId });
};

export const getEmployeeFinanceReceiptDetail = async ({ salonId, actorId, actorRole, receiptId }) => {
  const detail = await loadReceiptDetail({ salonId, receiptId });
  const isStaff = STAFF_ROLES.has(String(actorRole || "").toLowerCase());
  if (!isStaff && Number(detail.receipt.employee_id) !== Number(actorId)) {
    throw financeError("You are not allowed to view this receipt", 403);
  }
  return {
    ...detail,
    receipt: {
      ...detail.receipt,
      pdf_available: Boolean(detail.receipt.pdf_url),
      manual_receipt_available: Boolean(detail.receipt.manual_receipt_url),
      pdf_url: undefined,
      manual_receipt_url: undefined,
    },
    signatures: detail.signatures.map(({ signature_url: _privateReference, ...signature }) => ({
      ...signature,
      signature_asset_url: `/api/employee-finance/receipts/${receiptId}/signatures/${signature.id}`,
    })),
  };
};

export const getEmployeeFinanceReceiptSignature = async ({ salonId, actorId, actorRole, receiptId, signatureId }) => {
  await getEmployeeFinanceReceiptDetail({ salonId, actorId, actorRole, receiptId });
  const { rows } = await db.query(
    `SELECT rs.signature_url
     FROM employee_finance_receipt_signatures rs
     JOIN employee_finance_receipts r ON r.salon_id = rs.salon_id
       AND (rs.receipt_id = r.id OR rs.advance_request_id = r.advance_request_id OR rs.employee_payment_id = r.employee_payment_id)
     WHERE r.id = $1 AND r.salon_id = $2 AND rs.id = $3`,
    [receiptId, salonId, signatureId],
  );
  if (!rows[0]?.signature_url) throw financeError("Signature evidence was not found", 404);
  return rows[0].signature_url;
};

export const getEmployeeFinanceManualReceipt = async ({ salonId, actorId, actorRole, receiptId }) => {
  await getEmployeeFinanceReceiptDetail({ salonId, actorId, actorRole, receiptId });
  const { rows } = await db.query("SELECT manual_receipt_url FROM employee_finance_receipts WHERE id = $1 AND salon_id = $2", [receiptId, salonId]);
  if (!rows[0]?.manual_receipt_url) throw financeError("A manual receipt is not attached", 404);
  return rows[0].manual_receipt_url;
};

export const getEmployeeFinanceReceipts = async ({ salonId, actorId, actorRole }) => {
  const isStaff = STAFF_ROLES.has(String(actorRole || "").toLowerCase());
  const { rows } = await db.query(
    `SELECT * FROM (
       SELECT
         r.id, r.salon_id, r.employee_id, r.receipt_number, r.receipt_type,
         r.amount, r.issued_by, r.issued_at, r.acknowledged_by, r.acknowledged_at,
         r.pdf_url, r.finalized_at,
         (r.manual_receipt_url IS NOT NULL) AS manual_receipt_attached,
         EXISTS(SELECT 1 FROM employee_finance_receipt_signatures rs WHERE rs.receipt_id = r.id AND rs.signature_type = 'ACKNOWLEDGEMENT') AS has_employee_signature,
         EXISTS(SELECT 1 FROM employee_finance_receipt_signatures rs WHERE (rs.receipt_id = r.id OR rs.advance_request_id = r.advance_request_id OR rs.employee_payment_id = r.employee_payment_id) AND rs.signature_type = 'APPROVAL') AS has_management_signature,
         NULL::varchar AS settlement_method, NULL::varchar AS settlement_workflow_status,
         FALSE AS settlement_evidence_available, NULL::timestamptz AS employee_consented_at,
         NULL::text AS settlement_declaration, NULL::bigint AS advance_request_id,
         TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))) AS employee_name
       FROM employee_finance_receipts r
       JOIN users u ON u.id = r.employee_id AND u.salon_id = r.salon_id
       WHERE r.salon_id = $1
         AND ($2::boolean = TRUE OR r.employee_id = $3)
       UNION ALL
       SELECT
         asl.id, asl.salon_id, asl.employee_id, asl.receipt_number,
         'ADVANCE_SETTLEMENT'::varchar AS receipt_type,
         asl.amount, asl.settled_by AS issued_by, asl.settled_at AS issued_at,
         NULL::integer AS acknowledged_by, NULL::timestamptz AS acknowledged_at,
         NULL::text AS pdf_url, NULL::timestamptz AS finalized_at,
         FALSE AS manual_receipt_attached,
         (asl.settlement_method = 'PAYROLL_DEDUCTION' AND asl.employee_consent_signature_url IS NOT NULL) AS has_employee_signature,
         (asl.settlement_method <> 'PAYROLL_DEDUCTION' AND asl.settled_by_signature_url IS NOT NULL) AS has_management_signature,
         asl.settlement_method, asl.workflow_status AS settlement_workflow_status,
         CASE WHEN asl.settlement_method = 'PAYROLL_DEDUCTION'
           THEN asl.employee_consent_signature_url IS NOT NULL
           ELSE asl.settled_by_signature_url IS NOT NULL
         END AS settlement_evidence_available,
         asl.employee_consented_at,
         CASE WHEN asl.settlement_method = 'PAYROLL_DEDUCTION'
           THEN asl.employee_consent_declaration
           ELSE asl.settled_by_declaration
         END AS settlement_declaration,
         asl.advance_request_id,
         TRIM(CONCAT(COALESCE(u.first_name, ''), ' ', COALESCE(u.last_name, ''))) AS employee_name
       FROM employee_advance_settlements asl
       JOIN users u ON u.id = asl.employee_id AND u.salon_id = asl.salon_id
       WHERE asl.salon_id = $1
         AND asl.workflow_status = 'EFFECTIVE'
         AND ($2::boolean = TRUE OR asl.employee_id = $3)
     ) receipts
     ORDER BY issued_at DESC, id DESC`,
    [salonId, isStaff, actorId],
  );
  return rows.map(({ pdf_url, ...row }) => ({ ...row, amount: Number(row.amount || 0), pdf_available: Boolean(pdf_url) }));
};

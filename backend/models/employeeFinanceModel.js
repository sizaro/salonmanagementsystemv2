import db from "./database.js";

const normalizeDate = (value, label) => {
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    const error = new Error(`${label} must use YYYY-MM-DD`);
    error.statusCode = 400;
    throw error;
  }
  return String(value);
};

const normalizePeriodType = (value) => {
  const periodType = String(value || "").trim().toUpperCase();
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'CUSTOM'].includes(periodType)) {
    const error = new Error('period_type must be DAILY, WEEKLY, MONTHLY, or CUSTOM');
    error.statusCode = 400;
    throw error;
  }
  return periodType;
};

// This is intentionally a small, finance-specific directory. Cashiers need
// enough information to prepare an advance or payment, but never the private
// employee fields returned by the general user-management directory.
export const listFinanceEmployees = async ({ salonId }) => {
  const { rows } = await db.query(
    `SELECT id, first_name, last_name, role
     FROM users
     WHERE salon_id = $1
       AND LOWER(COALESCE(role, '')) IN ('employee', 'manager', 'cashier')
       AND LOWER(COALESCE(status, 'active')) = 'active'
     ORDER BY first_name ASC, last_name ASC, id ASC`,
    [salonId],
  );
  return rows;
};

export const getEmployeeFinanceOverview = async ({
  salonId,
  employeeId,
  startDate,
  endDate,
}) => {
  const from = normalizeDate(startDate, "start_date");
  const to = normalizeDate(endDate, "end_date");
  if ((from && !to) || (!from && to)) {
    const error = new Error("start_date and end_date must be supplied together");
    error.statusCode = 400;
    throw error;
  }
  if (from && from > to) {
    const error = new Error("end_date cannot be before start_date");
    error.statusCode = 400;
    throw error;
  }

  const { rows } = await db.query(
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
         SELECT COUNT(*)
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
       ), 0)::integer AS earning_entries,
       (
         SELECT MIN(ee.earning_date)::text
         FROM employee_earnings ee
         WHERE ee.salon_id = $1 AND ee.employee_id = $2
          AND ee.voided_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM employee_finance_cutovers cutover
            WHERE cutover.salon_id = ee.salon_id
              AND ee.earning_date <= cutover.legacy_ends_on
          )
           AND ($3::date IS NULL OR ee.earning_date >= $3::date)
           AND ($4::date IS NULL OR ee.earning_date <= $4::date)
       ) AS first_earning_date,
       (
         SELECT MAX(ee.earning_date)::text
         FROM employee_earnings ee
         WHERE ee.salon_id = $1 AND ee.employee_id = $2
          AND ee.voided_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM employee_finance_cutovers cutover
            WHERE cutover.salon_id = ee.salon_id
              AND ee.earning_date <= cutover.legacy_ends_on
          )
           AND ($3::date IS NULL OR ee.earning_date >= $3::date)
           AND ($4::date IS NULL OR ee.earning_date <= $4::date)
       ) AS last_earning_date,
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
           AND ($3::date IS NULL OR COALESCE(ep.disbursed_at, ep.created_at)::date >= $3::date)
           AND ($4::date IS NULL OR COALESCE(ep.disbursed_at, ep.created_at)::date <= $4::date)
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
           AND ($3::date IS NULL OR asl.settled_at::date >= $3::date)
           AND ($4::date IS NULL OR asl.settled_at::date <= $4::date)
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
           AND ($3::date IS NULL OR efs.settled_at::date >= $3::date)
           AND ($4::date IS NULL OR efs.settled_at::date <= $4::date)
       ), 0)::numeric AS fee_payroll_deductions,
       COALESCE((
         SELECT SUM(o.amount - COALESCE(effective.amount, 0))
         FROM employee_fee_obligations o
         LEFT JOIN LATERAL (
           SELECT SUM(s.amount)::numeric AS amount
           FROM employee_fee_settlements s
           WHERE s.fee_obligation_id = o.id AND s.salon_id = o.salon_id AND s.workflow_status = 'EFFECTIVE'
         ) effective ON TRUE
         WHERE o.salon_id = $1 AND o.employee_id = $2 AND o.workflow_status IN ('OPEN', 'SETTLEMENT_PENDING')
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = o.salon_id AND o.fee_date <= cutover.legacy_ends_on
           )
       ), 0)::numeric AS fees_outstanding,
       COALESCE((
         SELECT SUM(ar.requested_amount)
         FROM employee_advance_requests ar
         LEFT JOIN advances source_advance
           ON source_advance.id = ar.advance_id
          AND source_advance.salon_id = ar.salon_id
         LEFT JOIN employee_finance_cutovers cutover
           ON cutover.salon_id = ar.salon_id
         WHERE ar.salon_id = $1
           AND ar.employee_id = $2
           AND ar.workflow_status IN ('DISBURSED', 'ACKNOWLEDGED')
           AND NOT (
             cutover.salon_id IS NOT NULL
             AND COALESCE(ar.disbursed_at, ar.business_occurred_at, ar.created_at)::date <= cutover.legacy_ends_on
           )
       ), 0)::numeric AS advances_disbursed,
       COALESCE((
         SELECT SUM(asl.amount)
         FROM employee_advance_settlements asl
         WHERE asl.salon_id = $1
           AND asl.employee_id = $2
           AND asl.workflow_status = 'EFFECTIVE'
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = asl.salon_id
               AND asl.settled_at::date <= cutover.legacy_ends_on
           )
       ), 0)::numeric AS advances_settled`,
    [salonId, employeeId, from, to],
  );

  const overview = rows[0];
  return {
    employee_id: Number(employeeId),
    start_date: from,
    end_date: to,
    earned_amount: Number(overview.earned_amount || 0),
    earning_entries: Number(overview.earning_entries || 0),
    first_earning_date: overview.first_earning_date || null,
    last_earning_date: overview.last_earning_date || null,
    paid_amount: Number(overview.paid_amount || 0),
    payroll_deductions: Number(overview.payroll_deductions || 0),
    fee_payroll_deductions: Number(overview.fee_payroll_deductions || 0),
    fees_outstanding: Math.max(Number(overview.fees_outstanding || 0), 0),
    advances_disbursed: Number(overview.advances_disbursed || 0),
    advances_settled: Number(overview.advances_settled || 0),
    advances_outstanding: Math.max(
      Number(overview.advances_disbursed || 0) - Number(overview.advances_settled || 0),
      0,
    ),
    unpaid_amount: Math.max(
      Number(overview.earned_amount || 0)
        - Number(overview.paid_amount || 0)
        - Number(overview.payroll_deductions || 0)
        - Number(overview.fee_payroll_deductions || 0),
      0,
    ),
    payment_state: "RECORDED",
  };
};

export const getSalonFinanceSummary = async ({ salonId }) => {
  const { rows } = await db.query(
    `SELECT
       COALESCE((
         SELECT SUM(ee.amount)
         FROM employee_earnings ee
         WHERE ee.salon_id = $1
           AND ee.voided_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = ee.salon_id
               AND ee.earning_date <= cutover.legacy_ends_on
           )
       ), 0)::numeric AS earned_amount,
       COALESCE((
         SELECT COUNT(*)
         FROM employee_earnings ee
         WHERE ee.salon_id = $1
           AND ee.voided_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = ee.salon_id
               AND ee.earning_date <= cutover.legacy_ends_on
           )
       ), 0)::integer AS earning_entries,
       COALESCE((
         SELECT SUM(ep.requested_amount)
         FROM employee_payments ep
         WHERE ep.salon_id = $1
           AND ep.workflow_status IN ('DISBURSED', 'ACKNOWLEDGED')
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = ep.salon_id
               AND COALESCE(ep.business_occurred_at, ep.disbursed_at, ep.created_at)::date <= cutover.legacy_ends_on
           )
       ), 0)::numeric AS paid_amount,
       COALESCE((
         SELECT SUM(asl.amount)
         FROM employee_advance_settlements asl
         WHERE asl.salon_id = $1
           AND asl.settlement_method = 'PAYROLL_DEDUCTION'
           AND asl.workflow_status = 'EFFECTIVE'
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = asl.salon_id
               AND asl.settled_at::date <= cutover.legacy_ends_on
           )
       ), 0)::numeric AS payroll_deductions,
       COALESCE((
         SELECT SUM(efs.amount)
         FROM employee_fee_settlements efs
         WHERE efs.salon_id = $1
           AND efs.settlement_method = 'PAYROLL_DEDUCTION'
           AND efs.workflow_status = 'EFFECTIVE'
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = efs.salon_id
               AND efs.settled_at::date <= cutover.legacy_ends_on
           )
       ), 0)::numeric AS fee_payroll_deductions,
       COALESCE((
         SELECT COUNT(*)
         FROM employee_advance_requests ar
         WHERE ar.salon_id = $1
           AND ar.workflow_status = 'REQUESTED'
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = ar.salon_id
               AND COALESCE(ar.business_occurred_at, ar.created_at)::date <= cutover.legacy_ends_on
           )
       ), 0)::integer AS pending_advance_requests`,
    [salonId],
  );
  const summary = rows[0];
  const earned = Number(summary.earned_amount || 0);
  const paid = Number(summary.paid_amount || 0);
  const payrollDeductions = Number(summary.payroll_deductions || 0);
  const feePayrollDeductions = Number(summary.fee_payroll_deductions || 0);
  return {
    earned_amount: earned,
    paid_amount: paid,
    payroll_deductions: payrollDeductions,
    fee_payroll_deductions: feePayrollDeductions,
    unpaid_amount: Math.max(earned - paid - payrollDeductions - feePayrollDeductions, 0),
    earning_entries: Number(summary.earning_entries || 0),
    pending_advance_requests: Number(summary.pending_advance_requests || 0),
  };
};

// Read-only overview for the operational staff workspace. These figures use
// the same effective-payment and effective-settlement rules as the individual
// employee finance overview, so a pending request never changes a balance.
export const getStaffFinanceSnapshot = async ({ salonId, date }) => {
  const snapshotDate = normalizeDate(date, "date") || new Date().toISOString().slice(0, 10);
  const { rows } = await db.query(
    `SELECT
       u.id AS employee_id,
       u.first_name,
       u.last_name,
       u.role,
       COALESCE((
         SELECT SUM(ee.amount)
         FROM employee_earnings ee
         WHERE ee.salon_id = u.salon_id
           AND ee.employee_id = u.id
           AND ee.voided_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = ee.salon_id
               AND ee.earning_date <= cutover.legacy_ends_on
           )
           AND ee.earning_date = $2::date
       ), 0)::numeric AS earned_today,
       COALESCE((
         SELECT SUM(ee.amount)
         FROM employee_earnings ee
         WHERE ee.salon_id = u.salon_id
           AND ee.employee_id = u.id
           AND ee.voided_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = ee.salon_id
               AND ee.earning_date <= cutover.legacy_ends_on
           )
       ), 0)::numeric
       - COALESCE((
         SELECT SUM(ep.requested_amount)
         FROM employee_payments ep
         WHERE ep.salon_id = u.salon_id
           AND ep.employee_id = u.id
           AND ep.workflow_status IN ('DISBURSED', 'ACKNOWLEDGED')
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = ep.salon_id
               AND COALESCE(ep.business_occurred_at, ep.disbursed_at, ep.created_at)::date <= cutover.legacy_ends_on
           )
       ), 0)::numeric
       - COALESCE((
         SELECT SUM(asl.amount)
         FROM employee_advance_settlements asl
         WHERE asl.salon_id = u.salon_id
           AND asl.employee_id = u.id
           AND asl.settlement_method = 'PAYROLL_DEDUCTION'
           AND asl.workflow_status = 'EFFECTIVE'
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = asl.salon_id
               AND asl.settled_at::date <= cutover.legacy_ends_on
           )
       ), 0)::numeric
       - COALESCE((
         SELECT SUM(efs.amount)
         FROM employee_fee_settlements efs
         WHERE efs.salon_id = u.salon_id
           AND efs.employee_id = u.id
           AND efs.settlement_method = 'PAYROLL_DEDUCTION'
           AND efs.workflow_status = 'EFFECTIVE'
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = efs.salon_id
               AND efs.settled_at::date <= cutover.legacy_ends_on
           )
       ), 0)::numeric AS unpaid_amount,
       COALESCE((
         SELECT SUM(ar.requested_amount)
         FROM employee_advance_requests ar
         LEFT JOIN advances source_advance
           ON source_advance.id = ar.advance_id
          AND source_advance.salon_id = ar.salon_id
         LEFT JOIN employee_finance_cutovers cutover
           ON cutover.salon_id = ar.salon_id
         WHERE ar.salon_id = u.salon_id
           AND ar.employee_id = u.id
           AND ar.workflow_status IN ('DISBURSED', 'ACKNOWLEDGED')
           AND NOT (
             cutover.salon_id IS NOT NULL
             AND COALESCE(ar.disbursed_at, ar.business_occurred_at, ar.created_at)::date <= cutover.legacy_ends_on
           )
       ), 0)::numeric
       - COALESCE((
         SELECT SUM(asl.amount)
         FROM employee_advance_settlements asl
         WHERE asl.salon_id = u.salon_id
           AND asl.employee_id = u.id
           AND asl.workflow_status = 'EFFECTIVE'
           AND NOT EXISTS (
             SELECT 1 FROM employee_finance_cutovers cutover
             WHERE cutover.salon_id = asl.salon_id
               AND asl.settled_at::date <= cutover.legacy_ends_on
           )
       ), 0)::numeric AS advances_outstanding
     FROM users u
     WHERE u.salon_id = $1
       AND LOWER(COALESCE(u.role, '')) IN ('employee', 'manager', 'cashier')
       AND LOWER(COALESCE(u.status, 'active')) = 'active'
     ORDER BY u.first_name ASC, u.last_name ASC, u.id ASC`,
    [salonId, snapshotDate],
  );

  return {
    date: snapshotDate,
    employees: rows.map((row) => ({
      ...row,
      employee_id: Number(row.employee_id),
      earned_today: Number(row.earned_today || 0),
      unpaid_amount: Math.max(Number(row.unpaid_amount || 0), 0),
      advances_outstanding: Math.max(Number(row.advances_outstanding || 0), 0),
    })),
  };
};

export const listEmployeeFinancePeriods = async ({ salonId }) => {
  const { rows } = await db.query(
    `SELECT
       efp.id, efp.name, efp.period_type,
       efp.start_date::text AS start_date,
       efp.end_date::text AS end_date,
       efp.workflow_status,
       efp.created_at, efp.updated_at,
       creator.first_name || ' ' || creator.last_name AS created_by_name
     FROM employee_finance_periods efp
     LEFT JOIN users creator
       ON creator.id = efp.created_by AND creator.salon_id = efp.salon_id
     WHERE efp.salon_id = $1
     ORDER BY efp.start_date DESC, efp.end_date DESC, efp.id DESC`,
    [salonId],
  );
  return rows;
};

export const createEmployeeFinancePeriod = async ({
  salonId,
  createdBy,
  name,
  periodType,
  startDate,
  endDate,
}) => {
  const type = normalizePeriodType(periodType);
  const start = normalizeDate(startDate, "start_date");
  const end = normalizeDate(endDate, "end_date");
  if (!start || !end || end < start) {
    const error = new Error("A valid start_date and end_date are required");
    error.statusCode = 400;
    throw error;
  }

  const { rows } = await db.query(
    `INSERT INTO employee_finance_periods (
       salon_id, name, period_type, start_date, end_date, created_by
     ) VALUES ($1, $2, $3, $4::date, $5::date, $6)
     RETURNING
       id, name, period_type,
       start_date::text AS start_date,
       end_date::text AS end_date,
       workflow_status, created_at, updated_at`,
    [salonId, String(name || "").trim() || null, type, start, end, createdBy],
  );
  return rows[0];
};

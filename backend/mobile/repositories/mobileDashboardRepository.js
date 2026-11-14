import db from "../../models/database.js";

// This value expression is the same completed-service basis used by the
// existing statistics model, including the historical online-booking rule.
const serviceValue = `COALESCE(
  st.charged_service_amount,
  CASE
    WHEN LOWER(COALESCE(st.service_source, '')) = 'online_booking'
      THEN GREATEST(sd.service_amount - 500, 0)
    ELSE sd.service_amount
  END,
  0
)`;

export async function readMobileDashboard({ salonId, reportingDate, includeRevenue }) {
  const { rows } = await db.query(
    `SELECT s.name AS salon_name,
            COALESCE(NULLIF(BTRIM(s.timezone), ''), 'Africa/Kampala') AS timezone,
            COUNT(st.id)::integer AS completed_service_count,
            CASE WHEN $3::boolean
              THEN COALESCE(SUM(${serviceValue}), 0)::numeric
              ELSE NULL
            END AS revenue
       FROM salons s
       LEFT JOIN service_transactions st
         ON st.salon_id = s.id
        AND st.service_date = $2::date
        AND LOWER(TRIM(COALESCE(st.status, ''))) = 'completed'
       LEFT JOIN service_definitions sd
         ON sd.id = st.service_definition_id
        AND sd.salon_id = st.salon_id
      WHERE s.id = $1
      GROUP BY s.id, s.name, s.timezone`,
    [salonId, reportingDate, includeRevenue],
  );
  return rows[0] || null;
}

export async function readSalonTimezone(salonId) {
  const { rows } = await db.query(
    `SELECT COALESCE(NULLIF(BTRIM(timezone), ''), 'Africa/Kampala') AS timezone
       FROM salons
      WHERE id = $1`,
    [salonId],
  );
  return rows[0]?.timezone || null;
}

/**
 * Public, data-free status route used to prove the isolated mobile module is
 * mounted. It deliberately does not authenticate, create sessions, or expose
 * database, salon, or user information.
 */
export function mobileApiStatus(req, res) {
  res.status(200).json({
    status: "ok",
    service: "mobile-api",
    requestId: req.requestId,
  });
}

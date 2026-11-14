export function validateMobileLogin(req, res, next) {
  const email = String(req.body?.email || "").trim().toLowerCase();
  const password = typeof req.body?.password === "string" ? req.body.password : "";

  if (!email || !email.includes("@") || !password || password.length > 1024) {
    return res.status(400).json({ error: "Enter an email address and password.", requestId: req.requestId });
  }

  req.mobileLogin = {
    email,
    password,
    deviceLabel: typeof req.body?.deviceLabel === "string" ? req.body.deviceLabel : "",
  };
  return next();
}

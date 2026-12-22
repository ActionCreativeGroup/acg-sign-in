"use strict";
(async () => {
  const $ = (id) => document.getElementById(id);
  const show = (id) => ["loading", "signin", "consent"].forEach((s) => ($(s).hidden = s !== id));
  const say = (t) => ($("msg").textContent = t || "");
  const stop = (t) => { show(""); say(t); };

  if (window.top !== window.self) return stop("Open this page in its own window.");
  const cfg = window.HUB_CONFIG;
  const authId = new URLSearchParams(location.search).get("authorization_id");
  if (!authId) return stop("Start from Claude: open the sales hub connector and choose Connect.");

  const sb = supabase.createClient(cfg.supabaseUrl, cfg.publishableKey, { auth: { flowType: "pkce" } });
  // Only ever send people back to Claude.
  const isClaude = (u) => {
    try {
      const x = new URL(u);
      return x.protocol === "https:" && ["claude.ai", "claude.com"].includes(x.hostname);
    } catch { return false; }
  };
  const goBack = (u) => (isClaude(u) ? location.assign(u) : stop("This request didn't come from Claude, so it was stopped."));
  const busy = async (el, fn) => {
    const buttons = [...document.querySelectorAll("button")];
    buttons.forEach((b) => (b.disabled = true));
    say("");
    try { await fn(); } catch (e) { say("Something went wrong. Please try again."); console.error(e); }
    buttons.forEach((b) => (b.disabled = false));
  };

  function signIn() {
    show("signin");
    $("microsoft").hidden = !cfg.microsoft;
    $("emailForm").hidden = !cfg.emailCode;
    $("codeForm").hidden = true;
  }

  async function consent() {
    const { data, error } = await sb.auth.oauth.getAuthorizationDetails(authId);
    if (error) return stop("This sign-in request has expired. Go back to Claude and choose Connect again.");
    if (!("authorization_id" in data)) return goBack(data.redirect_url); // already allowed
    if (!isClaude(data.redirect_uri)) return stop("This request didn't come from Claude, so it was stopped.");
    $("who").textContent = data.user.email;
    $("client").textContent = data.client.name || "Claude";
    show("consent");
  }

  const decide = (method) => async () => {
    const { data, error } = await sb.auth.oauth[method](authId, { skipBrowserRedirect: true });
    if (error) return stop("This sign-in request has expired. Go back to Claude and choose Connect again.");
    goBack(data.redirect_url);
  };
  $("allow").onclick = (e) => busy(e.target, decide("approveAuthorization"));
  $("deny").onclick = (e) => busy(e.target, decide("denyAuthorization"));
  $("switch").onclick = (e) => busy(e.target, async () => { await sb.auth.signOut({ scope: "local" }); signIn(); });

  $("microsoft").onclick = (e) => busy(e.target, async () => {
    const { error } = await sb.auth.signInWithOAuth({
      provider: "azure",
      options: { scopes: "email", redirectTo: `${location.origin}${location.pathname}?authorization_id=${encodeURIComponent(authId)}` },
    });
    if (error) say("Microsoft sign-in isn't available right now.");
  });

  let email = "";
  $("emailForm").onsubmit = (e) => {
    e.preventDefault();
    busy(e.target, async () => {
      email = $("email").value.trim().toLowerCase();
      const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
      if (error) return say("Couldn't send a code. Check the email is the one you were invited with, or wait a few minutes.");
      $("emailForm").hidden = true;
      $("microsoft").hidden = true;
      $("codeForm").hidden = false;
      $("code").focus();
    });
  };
  $("codeForm").onsubmit = (e) => {
    e.preventDefault();
    busy(e.target, async () => {
      const { error } = await sb.auth.verifyOtp({ email, token: $("code").value.trim(), type: "email" });
      if (error) return say("That code isn't right or has expired.");
      await consent();
    });
  };

  try {
    const { data } = await sb.auth.getUser();
    if (data && data.user) await consent();
    else signIn();
  } catch (e) { console.error(e); stop("Couldn't reach the sign-in service. Please try again."); }
})();

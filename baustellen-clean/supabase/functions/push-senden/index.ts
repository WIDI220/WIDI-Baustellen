// Verschickt Push-Nachrichten an die Tablets. Aufruf nur aus der Datenbank (push_senden) mit Geheimnis.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";

Deno.serve(async (req) => {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: cfg, error } = await db.from("push_config").select("*").single();
  if (error) return new Response(error.message, { status: 500 });
  if (req.headers.get("x-push-geheimnis") !== cfg.geheimnis) return new Response("Nicht erlaubt", { status: 401 });

  // Beim ersten Aufruf Schlüsselpaar erzeugen; danach nie ändern, sonst verfallen alle Tablet-Anmeldungen
  if (!cfg.vapid_public) {
    const k = webpush.generateVAPIDKeys();
    const { error: e } = await db.from("push_config").update({ vapid_public: k.publicKey, vapid_private: k.privateKey }).is("vapid_public", null);
    if (e) return new Response(e.message, { status: 500 });
    return Response.json({ schluessel: "erzeugt" });
  }

  const { employees = [], titel, text } = await req.json();
  webpush.setVapidDetails("mailto:p.paredis@widi-hellersen.de", cfg.vapid_public, cfg.vapid_private);
  const { data: abos, error: e2 } = await db.from("push_abos").select("*").in("employee_id", employees);
  if (e2) return new Response(e2.message, { status: 500 });

  const ergebnis = await Promise.all((abos ?? []).map(async (a) => {
    try {
      await webpush.sendNotification({ endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } },
        JSON.stringify({ titel, text }), { TTL: 86400, urgency: "high" });
      return "ok";
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode;
      // 404/410: Tablet hat die Anmeldung verloren oder abbestellt
      if (code === 404 || code === 410) await db.from("push_abos").delete().eq("endpoint", a.endpoint);
      console.error("Push fehlgeschlagen", code, String(err).slice(0, 200));
      return `fehler ${code ?? String(err).slice(0, 80)}`;
    }
  }));
  return Response.json({ ergebnis });
});

// Where the try site answers: only from the countries and regions where Anthropic offers Claude
// (https://www.anthropic.com/supported-countries, read 2026-12-11), by Cloudflare's own reading of the visitor's address
// (request.cf.country, ISO 3166-1). Ukraine is offered except Crimea, Sevastopol, Donetsk, Kherson, Luhansk and
// Zaporizhzhia (request.cf.regionCode, ISO 3166-2). No country (Tor "T1", unknown "XX", or none) is not answered.
export const CLAUDE_COUNTRIES = new Set(`AL DZ AD AO AG AR AM AU AT AZ BS BH BD BB BE BZ BJ BT BO BA BW BR BN BG BF BI CV KH CM CA
CF TD CL CO KM CG CD CR CI HR CY CZ DK DJ DM DO EC EG SV GQ ER EE SZ ET FJ FI FR GA GM GE DE GH GR GD GT GN GW GY HT HN HU
IS IN ID IQ IE IL IT JM JP JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MG MW MY MV ML MT MH MR MU MX FM MD MC MN ME MA
MZ NA NR NP NL NZ NI NE NG MK NO OM PK PW PS PA PG PY PE PH PL PT QA RO RW KN LC VC WS SM ST SA SN RS SC SL SG SK SI SO
SB ZA KR SS ES LK SD SR SE CH TW TJ TZ TH TL TG TO TT TN TR TM TV UG UA AE GB US UY UZ VU VA VN ZM ZW`.split(/\s+/));
const UA_NOT = new Set(["43", "40", "14", "65", "09", "23"]);

// what Cloudflare says about the request (tests pass deps.where)
export function whereOf(request, deps) {
  const cf = deps?.where ? deps.where(request) : request.cf;
  return { country: String(cf?.country || "").toUpperCase(), region: String(cf?.regionCode || "") };
}
export function claudeOffered({ country, region }) {
  if (!CLAUDE_COUNTRIES.has(country)) return false;
  if (country === "UA" && UA_NOT.has(region)) return false;
  return true;
}
// the visitor, for the daily cap, without an account: their address (an IPv6 address by its /64, which one home holds),
// hashed with the site's secret, as a 48-bit number (the cap table's key)
export async function visitorId(request, env) {
  let ip = request.headers.get("cf-connecting-ip") || "";
  if (ip.includes(":")) ip = ip.split(":").slice(0, 4).join(":") + "::/64";
  if (!ip) return null;
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("kuron-try-ip:" + ip + ":" + (env.SESSION_SECRET || "")));
  const b = new Uint8Array(d);
  return b.slice(0, 6).reduce((n, x) => n * 256 + x, 0);
}

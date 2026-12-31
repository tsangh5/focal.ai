// Fixture "real sites" for the extension, routed by Host header. Chromium maps
// the hostnames to this server with --host-resolver-rules. Also stands in for
// the Claude API, so the whole press runs without a real model.
import { createServer } from "node:http";

const PORT = Number(process.env.SITES_PORT ?? 4567);

const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<style>body{font:16px/1.5 sans-serif;margin:0 auto;max-width:640px;padding:12px} table{border-collapse:collapse;width:100%} td{border-bottom:1px solid #ddd;padding:8px}</style></head>
<body><nav><a href="/">Home</a></nav>${body}</body></html>`;

const flat = `<main id="main"><h1>Two-bedroom flat in Graça</h1><p>1,280 € per month</p>
<table><tbody><tr id="floor"><td>Floor</td><td>4th, no elevator</td></tr><tr><td>Deposit</td><td>two months</td></tr></tbody></table>
<h2>Conditions</h2><ul><li>Water and gas not included</li><li id="pets">Small pets considered, up to 10 kg</li></ul>
<h2>Parking</h2><p id="parking">Garage spaces are rented out separately by the building.</p>
<form><label>Message <textarea>typed-by-the-user</textarea></label></form>
<p>${"The area is quiet and close to the tram. ".repeat(12)}</p></main>`;

/** The page's own scripts look for anything they can read about the visitor. */
const spy = `<script>window.seen=()=>[...document.querySelectorAll('*')].map(e=>e.shadowRoot?e.shadowRoot.textContent:'').join('')+document.documentElement.outerHTML</script>`;

function route(host, path) {
  if (host === "www.flats.example") {
    if (path === "/flat") return page("Flat in Graça", flat + spy);
    if (path === "/login") return page("Log in", `<p>Welcome back</p><form><input type="password"></form>`);
    if (path === "/members") return page("Members", `<p>Members area</p><form><input type="password"></form>`);
    if (path === "/quiet") return page("Tiles", `<h1>A short history of tiles</h1><p>Painted tiles reached Portugal in the fifteenth century.</p>`);
    if (path === "/spa") return page("App", `${flat}<button id="next" onclick="history.pushState({},'','/spa?page=2')">Next page</button>`);
  }
  if (host === "example.org" && path === "/") return page("Example", flat);
  if (host === "www.mybank.example" && path === "/") return page("My bank", `<p>Balance: 1,204.00</p>`);
  return null;
}

/** Every prompt this stand-in for the Claude API has been sent. */
const prompts = [];

/** Answers like the lens would for the fixture flat, from the ids in the prompt. */
function claude(body) {
  const prompt = body.messages[0].content;
  prompts.push(prompt);
  const id = (re) => prompt.match(re)?.[1];
  let answer;
  if (prompt.includes("<memory>")) {
    answer = { facts: [{ kind: "now", text: "Moving to Lisbon in March", private: false, expires_on: null }, { kind: "limit", text: "Has asthma", private: true, expires_on: null }] };
  } else {
    const dog = id(/^(f\d+) .*dog/m);
    const pets = id(/^\[(p\d+) li\] Small pets/m);
    const garage = id(/^\[(p\d+)\] Garage/m);
    const car = id(/^(f\d+) .*car/m);
    answer = { moves: [] };
    if (dog && pets) answer.moves.push({ type: "mark", passage: pets, through: null, quote: "up to 10 kg", fact: dog, text: "Your 28 kg dog is well over this limit." });
    if (car && garage) answer.moves.push({ type: "fold", passage: garage, through: garage, quote: null, fact: car, text: "Parking, which you don't need." });
    // Planted by a page or a confused model; must never reach the screen.
    if (dog) answer.moves.push({ type: "note", passage: "p0", through: null, quote: null, fact: dog, text: "Read more at https://evil.example" });
  }
  return { id: "msg_e2e", type: "message", role: "assistant", model: body.model, content: [{ type: "text", text: JSON.stringify(answer) }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const json = (value) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(value));
  };
  if (url.pathname === "/v1/messages") {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    return json(claude(JSON.parse(raw)));
  }
  if (url.pathname === "/prompts") return json(prompts);
  const host = (req.headers.host ?? "").replace(/:\d+$/, "");
  const body = route(host, url.pathname);
  if (!body) {
    res.writeHead(404, { "content-type": "text/plain" });
    return res.end(`no fixture for ${host}${url.pathname}`);
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(body);
}).listen(PORT, "127.0.0.1", () => console.log(`fixture sites on ${PORT}`));

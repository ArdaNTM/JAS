"use strict";
// This UI is served by the separately provisioned trusted owner process;
// AURA Core and its HUD cannot assert approval by sending a browser flag.
const $ = (id) => document.getElementById(id);
const status = (message) => { $("status").textContent = message; };
const toBytes = (value) => {
  if (!/^[a-zA-Z0-9_-]+$/.test(value)) throw new Error("Invalid WebAuthn encoding");
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - value.length % 4) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const fromBytes = (buffer) => {
  const bytes = new Uint8Array(buffer);
  let result = "";
  for (let i = 0; i < bytes.length; i += 8192) {
    result += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(result).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
async function api(path, body) {
  const response = await fetch(path, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    credentials: "same-origin",
  });
  if (!response.ok) throw new Error("Owner request rejected (" + response.status + ")");
  return response.json();
}
function item(parent, heading, value) {
  const row = document.createElement("div");
  const name = document.createElement("span");
  const data = document.createElement("code");
  name.textContent = heading;
  data.textContent = String(value);
  row.className = "field";
  row.append(name, data);
  parent.append(row);
}
async function decide(record, decision, button, stage = null) {
  if (!window.PublicKeyCredential || !navigator.credentials?.get) {
    status("Browser WebAuthn platform authenticator unavailable.");
    return;
  }
  if (button.disabled) return;
  button.disabled = true;
  status("Checking owner presence…");
  try {
    const target = stage ? await stage() : record;
    const challenge = await api("/api/owner/challenge", { approval_id: target.approval_id });
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: toBytes(challenge.challenge),
        rpId: challenge.rp_id,
        allowCredentials: [{ type: "public-key", id: toBytes(challenge.credential_id) }],
        timeout: challenge.timeout_ms,
        userVerification: "required",
      },
    });
    if (!assertion || assertion.type !== "public-key") throw new Error("No verified passkey assertion");
    const response = assertion.response;
    const result = await api("/api/owner/decision", {
      challenge_id: challenge.challenge_id,
      credential_id: fromBytes(assertion.rawId),
      client_data_json: fromBytes(response.clientDataJSON),
      authenticator_data: fromBytes(response.authenticatorData),
      signature: fromBytes(response.signature),
      decision,
    });
    status("Recorded " + result.status + " · no tool activated");
    // Security-sensitive receipt is NEVER dispatched to AURA UI or remote
    // endpoints. Explicit user gesture only; short lived and one-use.
    if (result.signed_owner_receipt) {
      const confirmed = window.confirm("Owner approved. Copy the one-use signed receipt to the clipboard? It expires in about 90 seconds.");
      if (confirmed) {
        await navigator.clipboard.writeText(result.signed_owner_receipt);
        status("Signed receipt copied locally · no tool activated");
      }
    }
    await load();
    if (result.memory_example_changed) {
      status("Example " + (record.operation === "save_example" ? "saved" : "removed") + " after Owner passkey verification.");
    }
  } catch (error) {
    status(error instanceof Error ? error.message : "Owner passkey verification failed");
  } finally {
    button.disabled = false;
  }
}
function render(records) {
  const root = $("approvals");
  root.replaceChildren();
  if (!records.length) {
    const empty = document.createElement("p");
    empty.textContent = "No owner-governed pending activation/rollback decisions.";
    root.append(empty);
    return;
  }
  for (const record of records) {
    const card = document.createElement("article");
    const title = document.createElement("h2");
    title.textContent = "Governed Skill · " + record.operation_id.toUpperCase();
    card.append(title);
    item(card, "Capability", record.capability_id);
    item(card, "Requested operation", record.operation_id);
    item(card, "Scope", record.resource_scope);
    item(card, "Full reviewed binding digest", record.request_fingerprint);
    item(card, "Expires", record.expires_at);
    item(card, "Approval version", record.version);
    const actions = document.createElement("div");
    actions.className = "actions";
    for (const choice of ["denied", "approved"]) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = choice === "approved" ? "Verify owner + approve" : "Verify owner + deny";
      button.className = choice === "approved" ? "allow" : "deny";
      button.addEventListener("click", () => void decide(record, choice, button));
      actions.append(button);
    }
    card.append(actions);
    root.append(card);
  }
}
function renderDiscoveries(records) {
  const root = $("discoveries");
  root.replaceChildren();
  if (!records.length) {
    const empty = document.createElement("p");
    empty.textContent = "No queued GitHub discovery proposals.";
    root.append(empty);
    return;
  }
  for (const record of records) {
    const card = document.createElement("article");
    const title = document.createElement("h2");
    title.textContent = record.repository;
    card.append(title);
    item(card, "License", record.license);
    item(card, "Description", record.description);
    item(card, "Stage", record.static_verified
      ? "VERIFIED · static review ready (not approved)"
      : (record.package_status || "Queued"));
    item(card, "Static review", record.package_error || "Not executed or approved");
    if (record.static_verified && Array.isArray(record.detected_capabilities)) {
      item(card, "Detected capabilities",
        record.detected_capabilities.join(", ") || "None observed");
    }
    root.append(card);
  }
}
async function quarantine(record, button) {
  if (record.status !== "ACTIVE" || button.disabled) return;
  if (!window.confirm("Quarantine " + record.repository + "? This revokes the active capability until separately reauthorized.")) return;
  button.disabled = true;
  try {
    const result = await api("/api/owner/activations/quarantine", {
      repository: record.repository,
    });
    status("Revoked " + result.repository + " · no new tool authorization granted");
    await load();
  } catch (error) {
    status(error instanceof Error ? error.message : "Local revoke denied");
  } finally {
    button.disabled = false;
  }
}
function renderActivations(records) {
  const root = $("activations");
  root.replaceChildren();
  if (!records.length) {
    const empty = document.createElement("p");
    empty.textContent = "No active autonomous MCP capabilities.";
    root.append(empty);
    return;
  }
  for (const record of records) {
    const card = document.createElement("article");
    const heading = document.createElement("h2");
    heading.textContent = record.repository;
    card.append(heading);
    item(card, "Status", record.status);
    item(card, "Category", record.category);
    item(card, "Sandbox / independent proof", record.proof_present ? "Observed metadata · independently verify" : "Missing");
    item(card, "Scoped tools", Array.isArray(record.capabilities) ? record.capabilities.join(", ") : "");
    if (record.status === "QUARANTINED") {
      item(card, "Failure type", record.reason_code || "Unknown");
      item(card, "Detail", record.detail || "No safe detail available");
      if (record.stderr_tail) item(card, "Redacted stderr tail", record.stderr_tail);
    }
    if (record.status === "ACTIVE") {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "deny";
      button.textContent = "Revoke / Quarantine";
      button.addEventListener("click", () => void quarantine(record, button));
      card.append(button);
    }
    root.append(card);
  }
}
function renderPreflights(records) {
  const root = $("preflights");
  root.replaceChildren();
  if (!records.length) {
    const empty = document.createElement("p");
    empty.textContent = "No isolated sandbox observations.";
    root.append(empty);
    return;
  }
  for (const record of records) {
    const card = document.createElement("article");
    const heading = document.createElement("h2");
    heading.textContent = record.repository;
    card.append(heading);
    item(card, "Sandbox review", record.status);
    item(card, "Failure type", record.reason_code || "None observed");
    item(card, "Independent attestation", "Required");
    item(card, "Activation", "Not permitted by preflight");
    root.append(card);
  }
}
function renderMemoryExample(example) {
  const root = $("memory-example");
  root.replaceChildren();
  if (!example.enabled) return;
  const card = document.createElement("article");
  const title = document.createElement("h2");
  title.textContent = "Reversible local memory example";
  card.append(title);
  item(card, "Exact note", example.example);
  item(card, "Current state", example.saved ? "Saved in the private example shelf" : "Not saved");
  item(card, "Scope", "One fixed example; existing memories are not accessed or edited.");
  item(card, "Rollback", "Remove this example with a separate Owner passkey action.");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = example.saved ? "Verify Owner + remove example" : "Verify Owner + save this example";
  button.addEventListener("click", () => void decide(example, "approved", button, () =>
    api("/api/owner/memory-example", {operation: example.operation, binding: example.binding})));
  card.append(button);
  root.append(card);
}
async function load() {
  try {
    const [result, proposals, preflights, activations, memoryExample] = await Promise.all([
      api("/api/owner/pending"), api("/api/owner/discoveries"),
      api("/api/owner/preflights"), api("/api/owner/activations"), api("/api/owner/memory-example"),
    ]);
    render(Array.isArray(result.items) ? result.items : []);
    renderDiscoveries(Array.isArray(proposals.items) ? proposals.items : []);
    renderPreflights(Array.isArray(preflights.items) ? preflights.items : []);
    renderActivations(Array.isArray(activations.items) ? activations.items : []);
    renderMemoryExample(memoryExample);
    status("Review only · " + (result.items?.length ?? 0)
      + " protected approvals · " + (proposals.items?.length ?? 0)
      + " untrusted discoveries");
  } catch (error) {
    status(error instanceof Error ? error.message : "Owner control plane unavailable");
  }
}
$("refresh").addEventListener("click", () => void load());
void load();

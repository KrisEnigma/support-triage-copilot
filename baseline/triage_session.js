#!/usr/bin/env node

const fs = require("fs");
const path = require("path");
const readline = require("readline");

const ROOT = path.resolve(__dirname, "..");
const TICKETS_FILE = path.join(ROOT, "data", "synthetic", "tickets_seed.jsonl");
const CSV_FILE = path.join(__dirname, "measurement-template.csv");

const VALID_PRIORITIES = ["low", "medium", "high", "critical"];
const VALID_ROUTES = [
  "billing",
  "account_support",
  "technical_support",
  "developer_support",
  "legal_ops",
  "trust_safety",
  "security_ops",
  "customer_success",
  "incident_response",
];
const VALID_ESCALATE = ["true", "false"];

function parseArgs() {
  const args = process.argv.slice(2);
  const out = { limit: null };

  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === "--limit" && args[i + 1]) {
      const n = Number(args[i + 1]);
      if (Number.isFinite(n) && n > 0) {
        out.limit = Math.floor(n);
      }
      i += 1;
    }
  }

  return out;
}

function loadTickets() {
  const raw = fs.readFileSync(TICKETS_FILE, "utf8").trim();
  if (!raw) return [];

  return raw
    .split("\n")
    .map((line) => JSON.parse(line))
    .map((t) => ({
      ticket_id: t.ticket_id,
      issue_type: t.product_area,
      subject: t.subject,
      description: t.description,
      customer_tier: t.customer_tier,
    }));
}

function parseCsvLine(line) {
  const fields = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];

    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(current);
      current = "";
    } else {
      current += ch;
    }
  }

  fields.push(current);
  return fields;
}

function csvEscape(value) {
  const v = String(value ?? "");
  if (v.includes(",") || v.includes('"') || v.includes("\n")) {
    return `"${v.replace(/"/g, '""')}"`;
  }
  return v;
}

function loadCompletedTicketIds() {
  const raw = fs.readFileSync(CSV_FILE, "utf8").trim();
  if (!raw) return new Set();

  const lines = raw.split("\n").slice(1);
  const done = new Set();

  for (const line of lines) {
    if (!line.trim()) continue;
    const cols = parseCsvLine(line);
    const ticketId = cols[0]?.trim();
    const seconds = cols[2]?.trim();
    const priority = cols[3]?.trim();
    const route = cols[4]?.trim();
    const escalate = cols[5]?.trim();

    const isComplete =
      ticketId &&
      seconds &&
      priority &&
      route &&
      (escalate === "true" || escalate === "false");

    if (isComplete) done.add(ticketId);
  }

  return done;
}

function appendCsvRow(row) {
  const line = [
    row.ticket_id,
    row.issue_type,
    row.manual_triage_seconds,
    row.manual_priority,
    row.manual_route,
    row.manual_escalate,
    row.notes,
  ]
    .map(csvEscape)
    .join(",");

  fs.appendFileSync(CSV_FILE, `\n${line}`);
}

function updateCsvRow(ticketId, row) {
  const raw = fs.readFileSync(CSV_FILE, "utf8");
  const lines = raw.split("\n");
  const out = [lines[0]];
  let replaced = false;

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;

    const cols = parseCsvLine(line);
    if (cols[0] === ticketId) {
      out.push(
        [
          row.ticket_id,
          row.issue_type,
          row.manual_triage_seconds,
          row.manual_priority,
          row.manual_route,
          row.manual_escalate,
          row.notes,
        ]
          .map(csvEscape)
          .join(",")
      );
      replaced = true;
    } else {
      out.push(line);
    }
  }

  if (!replaced) {
    out.push(
      [
        row.ticket_id,
        row.issue_type,
        row.manual_triage_seconds,
        row.manual_priority,
        row.manual_route,
        row.manual_escalate,
        row.notes,
      ]
        .map(csvEscape)
        .join(",")
    );
  }

  fs.writeFileSync(CSV_FILE, `${out.join("\n")}\n`);
}

function createPrompt() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const ask = (q) =>
    new Promise((resolve) => {
      rl.question(q, (answer) => resolve(answer.trim()));
    });

  return { rl, ask };
}

async function askChoice(ask, label, validValues) {
  while (true) {
    const answer = (await ask(`${label} [${validValues.join("/")}]: `)).toLowerCase();
    if (validValues.includes(answer)) return answer;
    console.log(`Invalid value. Use one of: ${validValues.join(", ")}`);
  }
}

async function askNote(ask) {
  return ask("notes (short reason): ");
}

async function run() {
  const { limit } = parseArgs();
  const tickets = loadTickets();
  const completed = loadCompletedTicketIds();

  const pending = tickets.filter((t) => !completed.has(t.ticket_id));
  const selected = limit ? pending.slice(0, limit) : pending;

  if (selected.length === 0) {
    console.log("No pending tickets. Baseline appears complete.");
    return;
  }

  console.log(`Pending tickets: ${pending.length}`);
  console.log(`This session: ${selected.length}`);
  console.log("Tip: use --limit 10 for one focused block.");

  const { rl, ask } = createPrompt();

  try {
    for (let i = 0; i < selected.length; i += 1) {
      const t = selected[i];

      console.log("\n----------------------------------------");
      console.log(`Ticket ${i + 1}/${selected.length}: ${t.ticket_id}`);
      console.log(`issue_type: ${t.issue_type}`);
      console.log(`customer_tier: ${t.customer_tier}`);
      console.log(`subject: ${t.subject}`);
      console.log(`description: ${t.description}`);
      console.log("Timer started now.");

      const startedAt = Date.now();
      const priority = await askChoice(ask, "manual_priority", VALID_PRIORITIES);
      const route = await askChoice(ask, "manual_route", VALID_ROUTES);
      const escalate = await askChoice(ask, "manual_escalate", VALID_ESCALATE);
      const notes = await askNote(ask);
      const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));

      const row = {
        ticket_id: t.ticket_id,
        issue_type: t.issue_type,
        manual_triage_seconds: elapsedSec,
        manual_priority: priority,
        manual_route: route,
        manual_escalate: escalate,
        notes,
      };

      updateCsvRow(t.ticket_id, row);
      console.log(`Saved ${t.ticket_id} in ${elapsedSec}s.`);
    }

    console.log("\nSession complete.");
  } finally {
    rl.close();
  }
}

run().catch((err) => {
  console.error("triage_session error:", err.message);
  process.exitCode = 1;
});

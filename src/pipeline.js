#!/usr/bin/env node
"use strict";

/**
 * pipeline.js — main entry point for the Support Triage Copilot.
 *
 * Usage:
 *   node src/pipeline.js                 # run all 50 tickets
 *   node src/pipeline.js --limit 10      # first 10 tickets
 *   node src/pipeline.js --mock          # force rule-based provider
 *   node src/pipeline.js --model gpt-4o  # override model (LLM mode only)
 *
 * Results written to: results/run_<ISO_TIMESTAMP>.jsonl
 */

const fs = require("fs");
const path = require("path");

const { triageWithMock } = require("./providers/mock");
const { triageWithLLM } = require("./providers/llm");

const ROOT = path.resolve(__dirname, "..");
const TICKETS_FILE = path.join(ROOT, "data", "synthetic", "tickets_seed.jsonl");
const RESULTS_DIR = path.join(ROOT, "results");

// ─── Schema validation ────────────────────────────────────────────────────────

const VALID_PRIORITIES = new Set(["low", "medium", "high", "critical"]);
const VALID_ROUTES = new Set([
  "billing",
  "technical_support",
  "account_support",
  "developer_support",
  "legal_ops",
  "trust_safety",
  "security_ops",
  "incident_response",
  "onboarding",
  "customer_success",
]);

function validateOutput(output, ticketId) {
  const errors = [];
  if (!output.ticket_id) errors.push("missing ticket_id");
  if (!VALID_PRIORITIES.has(output.priority))
    errors.push(`invalid priority: ${output.priority}`);
  if (!VALID_ROUTES.has(output.route))
    errors.push(`invalid route: ${output.route}`);
  if (typeof output.escalate !== "boolean")
    errors.push(`escalate must be boolean, got: ${typeof output.escalate}`);
  if (!output.initial_response || output.initial_response.trim().length === 0)
    errors.push("empty initial_response");

  if (errors.length > 0) {
    console.warn(`  [WARN] ${ticketId} validation errors: ${errors.join("; ")}`);
  }
  return errors.length === 0;
}

// ─── CLI args ─────────────────────────────────────────────────────────────────

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = { limit: null, mock: false, model: "gpt-4o-mini" };

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--limit" && args[i + 1]) {
      opts.limit = parseInt(args[++i], 10);
    } else if (args[i] === "--mock") {
      opts.mock = true;
    } else if (args[i] === "--model" && args[i + 1]) {
      opts.model = args[++i];
    }
  }
  return opts;
}

// ─── Load tickets ─────────────────────────────────────────────────────────────

function loadTickets(limit) {
  const raw = fs.readFileSync(TICKETS_FILE, "utf8").trim().split("\n");
  const lines = limit ? raw.slice(0, limit) : raw;
  return lines.map((line, i) => {
    try {
      return JSON.parse(line);
    } catch {
      throw new Error(`Failed to parse line ${i + 1}: ${line.slice(0, 80)}`);
    }
  });
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const opts = parseArgs();

  // Determine provider
  const hasLLMCreds = process.env.GITHUB_TOKEN || process.env.OPENAI_API_KEY;
  const useMock = opts.mock || !hasLLMCreds;
  const providerLabel = useMock
    ? "mock (rule-based)"
    : process.env.GITHUB_TOKEN
    ? `github-models/${opts.model}`
    : `openai/${opts.model}`;

  const tickets = loadTickets(opts.limit);

  console.log(`\n┌─ Support Triage Copilot — V1 Pipeline`);
  console.log(`│  Provider : ${providerLabel}`);
  console.log(`│  Tickets  : ${tickets.length}`);
  console.log(`└────────────────────────────────────────\n`);

  // Open results file upfront — write incrementally so no work is lost on kill
  if (!fs.existsSync(RESULTS_DIR)) fs.mkdirSync(RESULTS_DIR, { recursive: true });
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const outFile = path.join(
    RESULTS_DIR,
    `run_${timestamp}_${providerLabel.replace(/[\/ ]/g, "_")}.jsonl`
  );
  const outStream = fs.createWriteStream(outFile, { flags: "a" });

  let processed = 0;
  let passed = 0;
  let failed = 0;

  for (let i = 0; i < tickets.length; i++) {
    const ticket = tickets[i];
    const prefix = `[${String(i + 1).padStart(2, "0")}/${tickets.length}]`;

    process.stdout.write(`${prefix} ${ticket.ticket_id} — ${ticket.subject.slice(0, 50)} ... `);

    try {
      let output;
      if (useMock) {
        output = triageWithMock(ticket);
      } else {
        output = await triageWithLLM(ticket, opts.model);
      }

      const valid = validateOutput(output, ticket.ticket_id);
      // Write each result immediately — survives mid-run kills
      outStream.write(JSON.stringify(output) + "\n");
      processed++;

      const escalateStr = output.escalate ? "↑ESC" : "    ";
      console.log(
        `${output.priority.toUpperCase().padEnd(8)} ${escalateStr}  → ${output.route}`
      );
      if (valid) passed++;
      else failed++;
    } catch (err) {
      console.log(`ERROR: ${err.message}`);
      failed++;
    }

    // Delay between LLM calls — 800ms to stay within GitHub Models rate limits
    if (!useMock && i < tickets.length - 1) {
      await new Promise((r) => setTimeout(r, 800));
    }
  }

  outStream.end();
  await new Promise((resolve) => outStream.on("finish", resolve));

  console.log(`\n─────────────────────────────────────────`);
  console.log(`Processed : ${processed} tickets`);
  console.log(`Valid     : ${passed}  |  Issues: ${failed}`);
  console.log(`Results   → ${path.relative(ROOT, outFile)}`);
  console.log(`\nNext: node src/eval.js ${path.relative(ROOT, outFile)}`);
}

main().catch((err) => {
  console.error("\nFatal:", err.message);
  process.exit(1);
});

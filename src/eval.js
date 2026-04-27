#!/usr/bin/env node
"use strict";

/**
 * eval.js — accuracy report for a triage pipeline run.
 *
 * Compares pipeline output against expected_* fields in tickets_seed.jsonl.
 *
 * Usage:
 *   node src/eval.js results/run_<timestamp>.jsonl
 *
 * Metrics:
 *   - Exact match accuracy for: priority, route, escalate
 *   - Confusion pairs for priority (where the model was wrong)
 *   - Per-area breakdown
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const TICKETS_FILE = path.join(ROOT, "data", "synthetic", "tickets_seed.jsonl");

// ─── Load files ───────────────────────────────────────────────────────────────

function loadJSONL(filePath) {
  return fs
    .readFileSync(filePath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

// ─── Math helpers ─────────────────────────────────────────────────────────────

function pct(num, den) {
  if (den === 0) return "  n/a";
  return `${((num / den) * 100).toFixed(1).padStart(5)}%`;
}

// ─── Main ─────────────────────────────────────────────────────────────────────

function main() {
  const resultsFile = process.argv[2];
  if (!resultsFile) {
    console.error("Usage: node src/eval.js <results_file.jsonl>");
    process.exit(1);
  }

  const resultsPath = path.resolve(process.cwd(), resultsFile);
  if (!fs.existsSync(resultsPath)) {
    console.error(`File not found: ${resultsPath}`);
    process.exit(1);
  }

  const tickets = loadJSONL(TICKETS_FILE);
  const results = loadJSONL(resultsPath);

  // Index tickets by id
  const ticketMap = {};
  for (const t of tickets) ticketMap[t.ticket_id] = t;

  // ─── Compute metrics ─────────────────────────────────────────────────────────

  let totalPriority = 0, correctPriority = 0;
  let totalRoute = 0, correctRoute = 0;
  let totalEscalate = 0, correctEscalate = 0;

  // Confusion pairs: { "high→medium": 2, ... }
  const priorityConfusion = {};

  // Per-area stats: { billing: { total, correctPriority, correctRoute, correctEscalate } }
  const areaStats = {};

  const mismatches = [];

  for (const output of results) {
    const ticket = ticketMap[output.ticket_id];
    if (!ticket) {
      console.warn(`  [WARN] No source ticket found for ${output.ticket_id}`);
      continue;
    }

    const area = ticket.product_area;
    if (!areaStats[area]) {
      areaStats[area] = { total: 0, correctPriority: 0, correctRoute: 0, correctEscalate: 0 };
    }
    areaStats[area].total++;

    // Priority
    if (ticket.expected_priority) {
      totalPriority++;
      const match = output.priority === ticket.expected_priority;
      if (match) {
        correctPriority++;
        areaStats[area].correctPriority++;
      } else {
        const key = `${ticket.expected_priority}→${output.priority}`;
        priorityConfusion[key] = (priorityConfusion[key] || 0) + 1;
        mismatches.push({
          id: ticket.ticket_id,
          field: "priority",
          expected: ticket.expected_priority,
          got: output.priority,
          subject: ticket.subject,
        });
      }
    }

    // Route
    if (ticket.expected_route) {
      totalRoute++;
      if (output.route === ticket.expected_route) {
        correctRoute++;
        areaStats[area].correctRoute++;
      } else {
        mismatches.push({
          id: ticket.ticket_id,
          field: "route",
          expected: ticket.expected_route,
          got: output.route,
          subject: ticket.subject,
        });
      }
    }

    // Escalate
    if (ticket.expected_escalate !== undefined) {
      totalEscalate++;
      const expBool = ticket.expected_escalate === true || ticket.expected_escalate === "true";
      if (output.escalate === expBool) {
        correctEscalate++;
        areaStats[area].correctEscalate++;
      } else {
        mismatches.push({
          id: ticket.ticket_id,
          field: "escalate",
          expected: String(expBool),
          got: String(output.escalate),
          subject: ticket.subject,
        });
      }
    }
  }

  // ─── Print report ─────────────────────────────────────────────────────────────

  const runLabel = path.basename(resultsPath);
  console.log(`\n╔══════════════════════════════════════════════════════╗`);
  console.log(`║  Triage Eval Report                                  ║`);
  console.log(`╠══════════════════════════════════════════════════════╣`);
  console.log(`║  Run    : ${runLabel.slice(0, 42).padEnd(42)} ║`);
  console.log(`║  Tickets: ${String(results.length).padEnd(42)} ║`);
  console.log(`╚══════════════════════════════════════════════════════╝`);

  console.log(`\n── Accuracy ──────────────────────────────────────────`);
  console.log(`  Priority  : ${correctPriority}/${totalPriority}  ${pct(correctPriority, totalPriority)}`);
  console.log(`  Route     : ${correctRoute}/${totalRoute}  ${pct(correctRoute, totalRoute)}`);
  console.log(`  Escalate  : ${correctEscalate}/${totalEscalate}  ${pct(correctEscalate, totalEscalate)}`);

  const overall = correctPriority + correctRoute + correctEscalate;
  const overallTotal = totalPriority + totalRoute + totalEscalate;
  console.log(`  ─────────────────────────────────`);
  console.log(`  Overall   : ${overall}/${overallTotal}  ${pct(overall, overallTotal)}`);

  if (Object.keys(priorityConfusion).length > 0) {
    console.log(`\n── Priority Confusion Pairs ──────────────────────────`);
    const sorted = Object.entries(priorityConfusion).sort((a, b) => b[1] - a[1]);
    for (const [pair, count] of sorted) {
      console.log(`  expected→got  ${pair.padEnd(22)} ×${count}`);
    }
  }

  console.log(`\n── Per-Area Breakdown ────────────────────────────────`);
  console.log(`  ${"Area".padEnd(22)} ${"Pri".padStart(6)} ${"Route".padStart(6)} ${"Esc".padStart(6)}`);
  console.log(`  ${"─".repeat(22)} ${"─".repeat(6)} ${"─".repeat(6)} ${"─".repeat(6)}`);
  for (const [area, s] of Object.entries(areaStats).sort()) {
    const p = pct(s.correctPriority, s.total);
    const r = pct(s.correctRoute, s.total);
    const e = pct(s.correctEscalate, s.total);
    console.log(`  ${area.padEnd(22)} ${p} ${r} ${e}`);
  }

  if (mismatches.length > 0) {
    console.log(`\n── Mismatches ────────────────────────────────────────`);
    for (const m of mismatches.slice(0, 20)) {
      console.log(`  ${m.id}  [${m.field}]  expected=${m.expected}  got=${m.got}`);
      console.log(`         "${m.subject.slice(0, 60)}"`);
    }
    if (mismatches.length > 20) {
      console.log(`  ... and ${mismatches.length - 20} more`);
    }
  }

  console.log(`\n`);
}

main();

"use strict";

/**
 * mock.js — rule-based triage provider.
 *
 * No API key required. Deterministic logic derived from the same
 * rules as the LLM prompt so results are directly comparable.
 * Used as the baseline to beat with the real LLM.
 */

const AREA_TO_ROUTE = {
  billing: "billing",
  api: "technical_support",
  audio_generation: "technical_support",
  performance: "technical_support",
  developer_experience: "developer_support",
  account: "account_support",
  compliance: "legal_ops",
  security: "security_ops",
  trust_safety: "trust_safety",
  incident_response: "incident_response",
  onboarding: "customer_success",
  integrations: "technical_support",
};

const AREA_TO_BASE_PRIORITY = {
  incident_response: "critical",
  security: "high",
  compliance: "high",
  api: "high",
  billing: "medium",
  audio_generation: "medium",
  performance: "medium",
  developer_experience: "medium",
  account: "medium",
  trust_safety: "medium",
  onboarding: "low",
};

const PRIORITY_RANK = { low: 0, medium: 1, high: 2, critical: 3 };
const RANK_TO_PRIORITY = ["low", "medium", "high", "critical"];

function inferPriority(ticket) {
  let base = AREA_TO_BASE_PRIORITY[ticket.product_area] || "medium";
  let rank = PRIORITY_RANK[base];

  // Production outage signals in subject/description → critical
  const text = `${ticket.subject} ${ticket.description}`.toLowerCase();
  if (/outage|down|not working|production|all users|multiple regions/.test(text)) {
    rank = Math.max(rank, PRIORITY_RANK["critical"]);
  }

  // Enterprise upgrades by one level (cap at critical)
  if (ticket.customer_tier === "enterprise") {
    rank = Math.min(rank + 1, 3);
  }

  return RANK_TO_PRIORITY[rank];
}

function inferRoute(ticket) {
  return AREA_TO_ROUTE[ticket.product_area] || "technical_support";
}

function inferEscalate(ticket, priority) {
  if (priority === "critical") return true;
  if (ticket.customer_tier === "enterprise") {
    const sensitiveAreas = ["billing", "compliance", "security", "incident_response"];
    if (sensitiveAreas.includes(ticket.product_area)) return true;
  }
  return false;
}

function buildInitialResponse(ticket, priority, route) {
  const urgency =
    priority === "critical"
      ? "We have flagged this as critical and are investigating immediately."
      : priority === "high"
      ? "We have prioritized this and a specialist will follow up shortly."
      : "We have received your request and will respond within our standard SLA.";

  return (
    `Thank you for reaching out about "${ticket.subject}". ${urgency} ` +
    `Your case has been routed to our ${route.replace(/_/g, " ")} team who will be best placed to help.`
  );
}

/**
 * Synchronous rule-based triage. Returns a TriageOutput object.
 * @param {object} ticket
 * @returns {object} TriageOutput
 */
function triageWithMock(ticket) {
  const priority = inferPriority(ticket);
  const route = inferRoute(ticket);
  const escalate = inferEscalate(ticket, priority);
  const initial_response = buildInitialResponse(ticket, priority, route);
  const reasoning_summary = `Rule-based: area=${ticket.product_area}, tier=${ticket.customer_tier} → priority=${priority}, route=${route}, escalate=${escalate}.`;

  return {
    ticket_id: ticket.ticket_id,
    priority,
    route,
    escalate,
    initial_response,
    reasoning_summary,
  };
}

module.exports = { triageWithMock };

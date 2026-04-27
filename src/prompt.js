"use strict";

/**
 * prompt.js — builds the triage prompt for a single ticket.
 *
 * Single LLM call returns all triage decisions: priority, route,
 * escalate, initial_response, reasoning_summary.
 */

const ROUTING_OPTIONS = [
  "billing",
  "technical_support",
  "account_support",
  "developer_support",
  "legal_ops",
  "trust_safety",
  "security_ops",
  "incident_response",
  "customer_success",
];

const PRIORITY_OPTIONS = ["low", "medium", "high", "critical"];

/**
 * @param {object} ticket
 * @param {string} ticket.ticket_id
 * @param {string} ticket.product_area
 * @param {string} ticket.customer_tier  starter | pro | business | enterprise
 * @param {string} ticket.subject
 * @param {string} ticket.description
 * @returns {string} prompt string ready to send to the LLM
 */
function buildTriagePrompt(ticket) {
  return `You are a senior support operations analyst. Triage the following customer support ticket and return a JSON object only — no prose, no markdown fences.

TICKET:
- ID: ${ticket.ticket_id}
- Product area: ${ticket.product_area}
- Customer tier: ${ticket.customer_tier}
- Subject: ${ticket.subject}
- Description: ${ticket.description}

INSTRUCTIONS:

1. priority — one of: ${PRIORITY_OPTIONS.join(", ")}

   CRITICAL — any of the following:
   - Active outage affecting multiple users or a whole tenant (e.g., 5xx errors region-wide, all users locked out)
   - Confirmed data breach or exposed/leaked credentials (API key in public repo, unauthorized access confirmed)
   - Production regression immediately after a platform update that breaks a core workflow
   - SLA breach actively in progress for enterprise tier

   HIGH — all of the following conditions apply:
   - A major, primary function is fully blocked (not just degraded or slow) for the customer
   - AND it involves one of: payment/billing error, data integrity issue (missing/duplicate/corrupted data), authentication failure for an individual user, a critical integration stopped working
   - AND there is no obvious self-service workaround
   - Enterprise tier: upgrade from medium to high for any blocked core function.
   - DO NOT rate as high: documentation questions, how-to requests, cosmetic issues, minor inconveniences, standard admin tasks, or partial degradations where a workaround exists.

   MEDIUM — significant inconvenience but not blocking primary work:
   - Feature degraded but partially functional
   - Standard compliance or legal documentation requests (SOC 2, DPA, pentest reports, data retention questions)
   - Configuration questions that require support help
   - Integration behaving unexpectedly but not fully broken

   LOW — no functional impact:
   - How-to or guidance questions
   - Informational or setup questions
   - Cosmetic issues
   - Questions with clear documentation answers

2. route — one of: ${ROUTING_OPTIONS.join(", ")}

   Routing logic (apply in order — first match wins):
   - Active or suspected outage, regional unavailability, widespread 5xx → incident_response
   - Suspicious login activity, possible account compromise, leaked/exposed credentials, abuse → trust_safety
   - Security audit logs, pentest documentation, security questionnaires, security configuration → security_ops
   - DPA, GDPR data deletion, data retention, SOC 2, compliance documentation → legal_ops
   - Billing, invoices, payment methods, subscription, pricing, charges → billing
   - Onboarding, migration from competitor, implementation setup, success planning, launch readiness → customer_success
   - SDK questions, quickstart issues, API documentation problems, integration how-to for developers → developer_support
   - SSO/IdP configuration bugs, broken permission models, platform-level bugs in auth → technical_support
   - Login issues, password reset, 2FA problems, team invites, basic account management → account_support
   - Integration failures (Slack, Salesforce, HubSpot, Zapier, S3, webhooks), API errors, product bugs → technical_support

3. escalate — boolean. true if the ticket requires manager or specialist involvement.

   Escalate = true when ANY of the following apply:
   - Priority is critical
   - Confirmed data breach, exposed credentials, or unauthorized access on any tier
   - All users of a tenant are locked out or cannot perform primary function
   - Production regression after a platform/model update
   - Data integrity issue (duplicate records, missing data, corrupted output) on business or enterprise tier
   - Security incident (suspicious logins, audit log request for investigation) on non-starter tier
   - enterprise tier + billing dispute, compliance documentation, or legal request
   - business or enterprise tier + core workflow fully broken by a platform bug (not user config)
   - GDPR/legal data deletion requests on any tier

   Escalate = false when:
   - Starter tier with a non-security issue
   - Standard documentation requests (SOC 2, pentest report, retention policy) without urgency
   - How-to questions or guidance requests
   - Single-user convenience issues with available workarounds

4. initial_response — 2-3 sentence first reply to the customer. Professional, empathetic, specific to the issue. Do NOT say "I understand your frustration". Do NOT use filler phrases. Reference the specific problem.

5. reasoning_summary — 1 sentence internal note explaining why you assigned these values.

RETURN FORMAT (JSON only, no surrounding text):
{
  "ticket_id": "${ticket.ticket_id}",
  "priority": "<value>",
  "route": "<value>",
  "escalate": <true|false>,
  "initial_response": "<text>",
  "reasoning_summary": "<text>"
}`;
}

module.exports = { buildTriagePrompt, ROUTING_OPTIONS, PRIORITY_OPTIONS };

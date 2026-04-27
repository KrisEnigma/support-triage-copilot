"use strict";

/**
 * llm.js — LLM provider for triage.
 *
 * Priority order for credentials:
 *   1. GITHUB_TOKEN  → GitHub Models (free, rate-limited, no payment needed)
 *      Endpoint: https://models.inference.ai.azure.com
 *      Compatible with OpenAI SDK — zero changes needed.
 *      Get token: https://github.com/settings/tokens (no special scopes needed)
 *
 *   2. OPENAI_API_KEY → OpenAI directly (paid)
 *
 * Default model: gpt-4o-mini (available on both providers)
 */

const { OpenAI } = require("openai");
const { buildTriagePrompt } = require("../prompt");

let _client = null;

function getClient() {
  if (!_client) {
    if (process.env.GITHUB_TOKEN) {
      // GitHub Models — free tier, OpenAI-compatible API
      _client = new OpenAI({
        baseURL: "https://models.inference.ai.azure.com",
        apiKey: process.env.GITHUB_TOKEN,
      });
    } else if (process.env.OPENAI_API_KEY) {
      _client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    } else {
      throw new Error(
        "No LLM credentials found.\n" +
        "  Option A (free): export GITHUB_TOKEN=<your_github_pat>\n" +
        "  Option B (paid): export OPENAI_API_KEY=sk-...\n" +
        "  Option C      : node src/pipeline.js --mock"
      );
    }
  }
  return _client;
}

/**
 * Triages a ticket via the OpenAI API.
 * @param {object} ticket
 * @param {string} [model] defaults to gpt-4o-mini
 * @returns {Promise<object>} TriageOutput
 */
async function triageWithLLM(ticket, model = "gpt-4o-mini") {
  const client = getClient();
  const prompt = buildTriagePrompt(ticket);

  const response = await client.chat.completions.create({
    model,
    messages: [{ role: "user", content: prompt }],
    response_format: { type: "json_object" },
    temperature: 0.2, // low temperature for consistent structured output
  });

  const raw = response.choices[0].message.content;

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `LLM returned non-JSON for ticket ${ticket.ticket_id}: ${raw.slice(0, 200)}`
    );
  }

  // Ensure ticket_id is preserved (LLM should echo it, but defensive)
  parsed.ticket_id = ticket.ticket_id;

  return parsed;
}

module.exports = { triageWithLLM };

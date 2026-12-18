
import { z } from 'zod';

import {
  validateArgs,
  nonEmptyString,
} from '../validation.js';

export const searchFaqsSchema = z.object({
  query: nonEmptyString,
}).strict();

function normalizeText(text) {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

const STOPWORDS = new Set([
  'a', 'an', 'and', 'any', 'anyone', 'are', 'as', 'at', 'be', 'by', 'can',
  'could', 'do', 'does', 'for', 'from', 'get', 'have', 'how', 'i', 'if', 'in',
  'is', 'it', 'me', 'my', 'of', 'on', 'or', 'our', 'please', 'some', 'tell',
  'that', 'the', 'their', 'there', 'they', 'this', 'to', 'us', 'we', 'what',
  'when', 'where', 'which', 'who', 'will', 'with', 'would', 'you', 'your',
  'alcovia', 'program', 'programme',
]);

function stemToken(token) {
  if (token.length <= 3) {
    return token;
  }

  let stem = token
    .replace(/installment/g, 'instalment')
    .replace(/(?:ies)$/, 'y')
    .replace(/(?:ches|shes|xes|zes|sses)$/, (m) => m.slice(0, -2))
    .replace(/(?:ing|ed|ly)$/, '');

  if (stem.length > 3 && stem.endsWith('s') && !stem.endsWith('ss')) {
    stem = stem.slice(0, -1);
  }

  return stem;
}

function contentStems(text) {
  return [...new Set(
    normalizeText(text)
      .split(' ')
      .filter((token) => token.length > 1 && !STOPWORDS.has(token))
      .map(stemToken)
  )];
}

// Alternatives use AND between patterns and OR between groups.
// Match clues in any word order, without broad greedy wildcards.
const topics = [
  [/^what is the alcovia programme$/, [
    [/\b(?:what is (?:the )?alcovia|about alcovia|who is alcovia for|who can (?:join|apply|participate|enrol)|who is eligible|eligibility criteria)\b/],
    [/\b(?:age|ages|aged|years? old|grades?)\b/, /\b(?:limit|range|group|eligible|eligibility|minimum|maximum|join|apply|allowed|alcovia|program(?:me)?|old)\b/],
    [/\b(?:what is (?:the )?(?:alcovia )?program(?:me)?|program(?:me)? (?:overview|duration|length)|(?:how long|how does) (?:the )?program(?:me)?)\b/],
  ]],

  [/reschedule/, [
    [/\b(?:reschedul\w*|rebook\w*)\b/],
    [/\b(?:move|shift|postpone|push back|bring forward)\b/, /\b(?:sessions?|appointments?|meetings?|slots?|class(?:es)?)\b/],
    [/\b(?:change|switch)\b/, /\b(?:sessions?|appointments?|meetings?|slots?|class(?:es)?)\b/, /\b(?:time|timings?|date|slot|schedule)\b/],
    [/\b(?:change|switch) (?:my |the |a |our |this |that )?(?:session|appointment|meeting|slot)\b/],
    [/\b(?:notice period|minimum notice|how much notice)\b/],
    [/\bnotice\b/, /\b(?:hours?|advance|early|before|reschedul\w*|move|shift)\b/],
  ]],

  [/refund/, [
    [/\b(?:refund\w*|money back|reimburse\w*|return my money)\b/],
  ]],

  [/how long is a mentor session/, [
    [/\b(?:duration|length|how long|how many minutes|how much time|minutes? long|\d+\s*minutes?)\b/, /\b(?:sessions?|check ins?|mentoring|coaching|meetings?)\b/],
  ]],

  [/misses a session/, [
    [/\b(?:miss\w*|skip\w*|no show|absent|did not attend|didn t attend|cannot attend|can t attend|not attend)\b/, /\b(?:sessions?|appointments?|meetings?|class(?:es)?|child|student|son|daughter|kid)\b/],
    [/^(?:no show|absent)$/],
  ]],

  [/contact my coach/, [
    [/\b(?:contact|message|reach|talk to|speak to|chat with|call|connect with|reply|respond|response time)\b/, /\bcoach(?:es)?\b/],
  ]],

  [/progress report/, [
    [/\b(?:progress reports?|monthly reports?|parent reports?|written reports?)\b/],
    [/\bmonthly\b/, /\bupdates?\b/],
    [/\breports?\b/, /\bprogress\b/],
  ]],

  [/download the app/, [
    [/\b(?:download|install|find|where|link|get)\b/, /\bapp\b/],
    [/\b(?:app link|app store|play store)\b/],
  ]],

  [/workshops/, [
    [/^workshops?$/],
    [/\bworkshops?\b/, /\b(?:when|schedule|scheduled|held|times?|timings?|dates?|days?|how often|frequency|saturdays?)\b/],
  ]],

  [/change my mentor/, [
    [/\b(?:change|switch|replace|new|different|another|replacement)\b/, /\bmentors?\b/],
  ]],

  [/programme be paused/, [
    [/\b(?:paus\w*|on hold|take a break|temporary break|suspend\w*)\b/, /\b(?:program|programme|enrolment|enrollment|exams?|travel|weeks?)\b/],
    [/^pause$/],
  ]],

  [/what is a roadmap/, [
    [/^(?:roadmaps?|milestones?)$/],
    [/\bwhat (?:is|are) (?:a |an |the )?(?:roadmaps?|milestones?)\b/],
    [/\b(?:explain|define|meaning|definition|how .* work)\b/, /\b(?:roadmaps?|milestones?)\b/],
  ]],

  [/progress tracked/, [
    [/\b(?:track\w*|monitor\w*|measure\w*|record\w*|log\w*)\b/, /\bprogress\b/],
  ]],

  [/payment methods/, [
    [/\b(?:payment methods?|upi|net banking|instal+ments?|installments?|quarterly payments?)\b/],
    [/\b(?:how (?:do|can) (?:i|we) pay|pay(?:ing)? in|pay by)\b/],
    [/\b(?:pay|payment|accept\w*)\b/, /\b(?:cards?|credit|debit)\b/],
  ]],

  [/sibling discount/, [
    [/\b(?:sibling discount|family discount)\b/],
    [/^siblings?$/],
    [/\b(?:siblings?|second child|second kid|two children|brother|sister)\b/, /\b(?:discount|fees?|price|cost|off)\b/],
  ]],

  [/winter break/, [
    [/\b(?:winter break|winter holidays?|christmas break|holiday break)\b/],
    [/\b(?:sessions?|appointments?|open|closed|break|holidays?)\b/, /\b(?:new year|(?:december|dec) (?:30|31)(?:st|th)?|(?:30|31)(?:st|th)? (?:december|dec)|(?:january|jan) [1-3](?:st|nd|rd)?|[1-3](?:st|nd|rd)? (?:january|jan))\b/],
    [/^(?:(?:december|dec) (?:30|31)(?:st|th)?|(?:30|31)(?:st|th)? (?:december|dec)|(?:january|jan) [1-3](?:st|nd|rd)?|[1-3](?:st|nd|rd)? (?:january|jan)|new year)$/],
  ]],

  [/student data protected/, [
    [/\b(?:privacy|data protection|data security|confidential\w*)\b/],
    [/\b(?:who|can anyone)\b/, /\b(?:see|access|view)\b/, /\b(?:data|information|records|profile)\b/],
    [/\b(?:data|information|records)\b/, /\b(?:shared|disclos\w*|protect\w*|safe|private)\b/],
  ]],

  [/retention discount/, [
    [/\b(?:retention discount|renewal discount|discount on renewal|founder approval)\b/],
    [/^retention$/],
    [/\b(?:retention|renewal)\b/, /\b(?:discount|offer|off)\b/],
  ]],

  [/escalation sla/, [
    [/\b(?:sla|escalation\w*|escalat\w*)\b/],
  ]],

  [/support hours on whatsapp/, [
    [/\b(?:support hours|support timings?|support time|whatsapp support|customer support hours|when is support)\b/],
    [/\bwhatsapp\b/, /\b(?:when|hours?|times?|timings?|available|open|opening|close|closing|closed|support|help)\b/],
  ]],

  [/certificate/, [
    [/\b(?:certificat\w*|portfolio)\b/],
  ]],

  [/university applications/, [
    [/\b(?:university|universities|college|admissions?|activity list)\b/],
  ]],
];

// Keep only the newest version of each FAQ question.
export function getCurrentFaqs(faqs) {
  const current = new Map();

  for (const faq of faqs) {
    const key = normalizeText(faq.question);
    const existing = current.get(key);

    if (!existing || faq.updated_at > existing.updated_at) {
      current.set(key, faq);
    }
  }

  return [...current.values()];
}

function isVisible(faq, role) {
  return (
    faq.audience === 'all' ||
    (role === 'coach' && faq.audience === 'internal')
  );
}

function intentScore(query, faq) {
  const question = normalizeText(faq.question);

  if (query === question) {
    return 1000;
  }

  const topic = topics.find(
    ([questionPattern]) => questionPattern.test(question)
  );

  if (!topic) {
    return 0;
  }

  // General programme overview does not answer fee, price, cost or charge queries.
  if (
    /^what is the alcovia programme$/.test(question) &&
    /\b(?:fee|fees|cost|price|pricing|charges?)\b/.test(query)
  ) {
    return 0;
  }

  // Moving a session and changing a mentor are different requests.
  if (
    /change my mentor/.test(question) &&
    /\b(?:sessions?|appointments?|meetings?|slots?)\b/.test(query) &&
    /\b(?:time|timings?|date|slot|schedule)\b/.test(query)
  ) {
    return 0;
  }

  const matches = topic[1].filter(
    (alternative) => alternative.every(
      (pattern) => pattern.test(query)
    )
  );

  // Prefer an intent supported by multiple independent clues.
  return matches.length
    ? 100 + Math.max(...matches.map((item) => item.length))
    : 0;
}

function isOutOfScopeForLexicalFallback(query) {
  if (/\bcancel\w*\b/.test(query)) {
    return true;
  }

  if (
    /\b(?:how much|what is the)\b/.test(query) &&
    /\b(?:fee|fees|cost|price|pricing|charges?)\b/.test(query) &&
    !/\b(?:discount|refund|sibling|renewal|retention)\b/.test(query)
  ) {
    return true;
  }

  if (
    /\bmy\b/.test(query) &&
    /\b(?:next session|upcoming session|past session|roadmap|milestone)\b/.test(query)
  ) {
    return true;
  }

  return false;
}

function buildIdfIndex(faqs) {
  const docFreq = new Map();

  for (const faq of faqs) {
    const stems = new Set([
      ...contentStems(faq.question),
      ...contentStems(faq.answer),
    ]);

    for (const stem of stems) {
      docFreq.set(stem, (docFreq.get(stem) ?? 0) + 1);
    }
  }

  const total = faqs.length;
  const idf = new Map();

  for (const [stem, freq] of docFreq.entries()) {
    idf.set(stem, Math.log((total + 1) / (freq + 0.5)) + 0.5);
  }

  return idf;
}

function lexicalScore(query, faq, idf) {
  if (isOutOfScopeForLexicalFallback(query)) {
    return 0;
  }

  const queryStems = contentStems(query);

  if (queryStems.length === 0) {
    return 0;
  }

  const qStems = new Set(contentStems(faq.question));
  const aStems = new Set(contentStems(faq.answer));

  let matchedCount = 0;
  let questionMatchedCount = 0;
  let weightedScore = 0;

  for (const stem of queryStems) {
    const inQ = qStems.has(stem);
    const inA = aStems.has(stem);

    if (!inQ && !inA) {
      continue;
    }

    matchedCount += 1;
    if (inQ) {
      questionMatchedCount += 1;
    }

    const weight = idf.get(stem) ?? 1;
    weightedScore += weight * (inQ ? 2 : 1);
  }

  // Require strong lexical evidence: either two question stems or three
  // total matched stems (with at least one in the question) plus coverage.
  const coverage = matchedCount / queryStems.length;
  const strongQuestionMatch = questionMatchedCount >= 2;
  const strongMultiMatch =
    matchedCount >= 3 && questionMatchedCount >= 1;

  if (
    (!strongQuestionMatch && !strongMultiMatch) ||
    coverage < 0.4 ||
    weightedScore < 4.5
  ) {
    return 0;
  }

  return Math.min(99, Math.round(weightedScore * 5));
}

export function searchFaqs(store, caller, args) {
  const { query } = validateArgs(
    searchFaqsSchema,
    args
  );

  const normalizedQuery = normalizeText(query);

  const visibleFaqs = getCurrentFaqs(store.data.faqs)
    .filter((faq) => isVisible(faq, caller.role));

  let scored = visibleFaqs
    .map((faq) => ({
      faq,
      score: intentScore(normalizedQuery, faq),
    }))
    .filter((item) => item.score > 0);

  if (scored.length === 0) {
    const idf = buildIdfIndex(visibleFaqs);

    scored = visibleFaqs
      .map((faq) => ({
        faq,
        score: lexicalScore(normalizedQuery, faq, idf),
      }))
      .filter((item) => item.score > 0);
  }

  const results = scored
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.faq.updated_at.localeCompare(a.faq.updated_at) ||
        a.faq.faq_id.localeCompare(b.faq.faq_id)
    )
    .map(({ faq }) => ({
      faq_id: faq.faq_id,
      question: faq.question,
      answer: faq.answer,
      updated_at: faq.updated_at,
    }));

  return { results };
}

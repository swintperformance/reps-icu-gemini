import test from "node:test";
import assert from "node:assert/strict";
import {
  buildThreadSummaries,
  filterLinkableAthletes,
  filterThreadSummaries,
  formatMessageTimestamp,
  mergeIncomingMessage,
  totalUnreadCount,
  type DirectMessage,
  type MessageThread,
} from "./messaging";
import type { Athlete } from "./training";

const coachId = "coach-1";
const athletes: Athlete[] = [
  {
    id: "ath-1",
    name: "Maya Lin",
    initials: "ML",
    sport: "Weightlifting",
    dob: "1998-05-01",
    bodyweight: 140,
    unit: "lb",
    roundingIncrement: 5,
    program: "Strength",
    maxes: {},
    color: "mint",
  },
  {
    id: "ath-2",
    name: "Devon Brooks",
    initials: "DB",
    sport: "Track",
    dob: "2000-02-14",
    bodyweight: 185,
    unit: "lb",
    roundingIncrement: 5,
    program: "Power",
    maxes: {},
    color: "sand",
  },
  {
    id: coachId,
    name: "Coach Self",
    initials: "CS",
    sport: "Coach",
    dob: "1990-01-01",
    bodyweight: 190,
    unit: "lb",
    roundingIncrement: 5,
    program: "Self",
    maxes: {},
    color: "mint",
  },
];

test("buildThreadSummaries sorts by last_message_at desc and counts only unread incoming messages", () => {
  const threads: MessageThread[] = [
    {
      id: "t-old",
      coach_id: coachId,
      athlete_id: "ath-1",
      last_message_at: "2027-01-01T10:00:00Z",
      created_at: "2027-01-01T09:00:00Z",
    },
    {
      id: "t-new",
      coach_id: coachId,
      athlete_id: "ath-2",
      last_message_at: "2027-01-02T12:00:00Z",
      created_at: "2027-01-01T09:00:00Z",
    },
  ];
  const messages: DirectMessage[] = [
    {
      id: "m-1",
      thread_id: "t-old",
      sender_id: "ath-1",
      body: "Ready for squats",
      read_at: null,
      created_at: "2027-01-01T10:00:00Z",
    },
    {
      id: "m-2",
      thread_id: "t-old",
      sender_id: coachId,
      body: "See you at 4!",
      read_at: null,
      created_at: "2027-01-01T10:05:00Z",
    },
    {
      id: "m-3",
      thread_id: "t-new",
      sender_id: "ath-2",
      body: "Hamstring feels tight",
      read_at: null,
      created_at: "2027-01-02T11:55:00Z",
    },
    {
      id: "m-4",
      thread_id: "t-new",
      sender_id: "ath-2",
      body: "Should I swap RDLs?",
      read_at: null,
      created_at: "2027-01-02T12:00:00Z",
    },
  ];

  const summaries = buildThreadSummaries({
    threads,
    messages,
    athletes,
    currentUserId: coachId,
  });

  assert.equal(summaries[0]?.thread.id, "t-new");
  assert.equal(summaries[0]?.unreadCount, 2);
  assert.equal(summaries[0]?.lastMessageBody, "Should I swap RDLs?");
  assert.equal(summaries[1]?.thread.id, "t-old");
  assert.equal(summaries[1]?.unreadCount, 1); // excludes outgoing coach message m-2
  assert.equal(totalUnreadCount(summaries), 3);

  assert.equal(filterThreadSummaries(summaries, "hamstring").length, 0);
  assert.equal(filterThreadSummaries(summaries, "swap").length, 1);
  assert.equal(filterThreadSummaries(summaries, "maya").length, 1);
});

test("filterLinkableAthletes excludes current user and filters by name/sport", () => {
  const all = filterLinkableAthletes(athletes, coachId, "");
  assert.deepEqual(
    all.map((a) => a.id),
    ["ath-1", "ath-2"],
  );
  assert.deepEqual(
    filterLinkableAthletes(athletes, coachId, "track").map((a) => a.id),
    ["ath-2"],
  );
});

test("mergeIncomingMessage reconciles optimistic message cleanly without duplication", () => {
  const optimistic: DirectMessage = {
    id: "temp-1",
    thread_id: "t-1",
    sender_id: coachId,
    body: "Nice work today",
    read_at: null,
    created_at: "2027-01-02T12:00:00Z",
    optimistic: true,
  };
  const real: DirectMessage = {
    id: "uuid-99",
    thread_id: "t-1",
    sender_id: coachId,
    body: "Nice work today",
    read_at: null,
    created_at: "2027-01-02T12:00:01Z",
  };
  const merged = mergeIncomingMessage([optimistic], real);
  assert.equal(merged.length, 1);
  assert.equal(merged[0]?.id, "uuid-99");
  assert.equal(merged[0]?.optimistic, false);

  const deduped = mergeIncomingMessage(merged, real);
  assert.equal(deduped.length, 1);
});

test("formatMessageTimestamp handles invalid and valid timestamps gracefully", () => {
  assert.equal(formatMessageTimestamp(null), "");
  assert.equal(formatMessageTimestamp("not-a-date"), "");
  const formatted = formatMessageTimestamp("2027-01-02T12:00:00Z", Date.parse("2027-01-02T12:30:00Z"));
  assert.ok(formatted.length > 0);
});

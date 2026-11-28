import { describe, expect, it, vi } from "vitest";

vi.mock("./lib/supabase", () => ({ supabase: {} }));
vi.mock("./contexts/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));

import { parseQuestions } from "./MockExam";

describe("mock exam question parsing", () => {
  it("keeps legacy questions without classification metadata usable", () => {
    const questions = parseQuestions(`
LOM_1
Q. What is a catalog?
O. A list
*O. A structured record
Y: A catalog contains structured records.
`);
    expect(questions).toHaveLength(1);
    expect(questions[0].classification).toBeUndefined();
    expect(questions[0].stem).toBe("What is a catalog?");
  });

  it("parses classification metadata without rendering it as question text", () => {
    const questions = parseQuestions(`
CC_1
Q. Which rule is descriptive?
O. DDC
*O. AACR2r
C: {"subject_id":"cataloging-classification","topic_id":"descriptive-cataloging","subtopic_id":"aacr2r","competency_id":"aacr2r-descriptive-rules"}
Y: AACR2r is descriptive cataloging.
`);
    expect(questions).toHaveLength(1);
    expect(questions[0].classification).toEqual({
      subject_id: "cataloging-classification",
      topic_id: "descriptive-cataloging",
      subtopic_id: "aacr2r",
      competency_id: "aacr2r-descriptive-rules",
    });
    expect(questions[0].stem).not.toContain("C:");
  });

  it("preserves multiple questions and multiline text with special characters", () => {
    const questions = parseQuestions(`
RBU_1
Q. What should a librarian consider?
including privacy & confidentiality.
O. \"Only speed\"
*O. Copyright, privacy, & confidentiality
C: {"subject_id":"reference-bibliography-information-services","topic_id":"trends-issues-reference-service","subtopic_id":"issues-reference-service","competency_id":"copyright-privacy-confidentiality"}
Y: The <legal> issues include privacy.

Q. What is 2 + 2?
*O. 4
O. 3
`);
    expect(questions).toHaveLength(2);
    expect(questions[0].stem).toContain("privacy & confidentiality.");
    expect(questions[0].explanation).toBe("The <legal> issues include privacy.");
  });

  it("does not treat a C: stem continuation as classification before options", () => {
    const questions = parseQuestions(`
CC_1
Q. Consider C: punctuation
O. One
*O. Two
`);
    expect(questions).toHaveLength(1);
    expect(questions[0].stem).toBe("Consider C: punctuation");
    expect(questions[0].classification).toBeUndefined();
  });
});

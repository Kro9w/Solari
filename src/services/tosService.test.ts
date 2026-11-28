import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  validateQuestionClassification,
  validateTaxonomy,
  type Taxonomy,
} from "./tosService";

function makeTaxonomy(overrides?: Record<string, unknown>): Taxonomy {
  const base = {
    schema_version: "1.0.0",
    metadata: {
      id: "test-tos",
      name: "Test TOS",
      version: "1.0.0",
      effective_date: null,
      description: "Test",
      total_questions: 10,
    },
    subjects: [
      {
        id: "subject-a",
        name: "Subject A",
        order: 1,
        question_allocation: 10,
        topics: [
          {
            id: "topic-a",
            name: "Topic A",
            order: 1,
            question_allocation: 10,
            subtopics: [
              {
                id: "subtopic-a",
                name: "Subtopic A",
                order: 1,
                question_allocation: 10,
              },
            ],
          },
        ],
        competencies: [
          {
            id: "competency-a",
            topic_id: "topic-a",
            name: "Competency A",
            question_allocation: 10,
            order: 1,
          },
        ],
      },
    ],
  };
  return validateTaxonomy({ ...base, ...overrides });
}

describe("TOS taxonomy validation", () => {
  it("loads and validates the initial TOS configuration", () => {
    const raw = JSON.parse(readFileSync("public/data/tos/lle-tos-v1.txt", "utf8"));
    const taxonomy = validateTaxonomy(raw);
    expect(taxonomy.subjects).toHaveLength(6);
    expect(taxonomy.metadata.total_questions).toBe(600);
    expect(
      taxonomy.subjects.find((subject) =>
        subject.id === "selection-acquisition-multimedia",
      )?.competency_allocation_status,
    ).toBe("inconsistent_source");
    expect(
      taxonomy.subjects.find((subject) =>
        subject.id === "indexing-abstracting",
      )?.competency_allocation_status,
    ).toBe("inconsistent_source");
  });
  it("accepts a valid configuration", () => {
    expect(makeTaxonomy().subjects).toHaveLength(1);
  });

  it("supports subjects without competencies", () => {
    const taxonomy = makeTaxonomy({
      subjects: [
        {
          id: "subject-a",
          name: "Subject A",
          order: 1,
          question_allocation: 10,
          topics: [
            {
              id: "topic-a",
              name: "Topic A",
              order: 1,
              question_allocation: 10,
              subtopics: [
                { id: "subtopic-a", name: "Subtopic A", order: 1, question_allocation: 10 },
              ],
            },
          ],
          competencies: [],
        },
      ],
    });
    expect(taxonomy.subjects[0].competencies).toEqual([]);
  });

  it("rejects malformed allocation sums", () => {
    expect(() =>
      makeTaxonomy({
        subjects: [
          {
            id: "subject-a",
            name: "Subject A",
            order: 1,
            question_allocation: 10,
            topics: [
              {
                id: "topic-a",
                name: "Topic A",
                order: 1,
                question_allocation: 10,
                subtopics: [
                  { id: "subtopic-a", name: "Subtopic A", order: 1, question_allocation: 9 },
                ],
              },
            ],
            competencies: [],
          },
        ],
      }),
    ).toThrow(/subtopic allocations sum/i);
  });

  it("rejects malformed JSON and unsupported schemas", () => {
    expect(() => validateTaxonomy(null)).toThrow(/JSON object/i);
    expect(() => validateTaxonomy({ schema_version: "9.0.0" })).toThrow(/Unsupported schema/i);
  });

  it("rejects duplicate and invalid references", () => {
    expect(() =>
      makeTaxonomy({
        subjects: [
          {
            id: "subject-a",
            name: "Subject A",
            order: 1,
            question_allocation: 10,
            topics: [],
            competencies: [],
          },
          {
            id: "subject-a",
            name: "Subject A duplicate",
            order: 2,
            question_allocation: 10,
            topics: [],
            competencies: [],
          },
        ],
      }),
    ).toThrow(/at least one topic|Duplicate subject/i);
  });
});

describe("question classification validation", () => {
  it("accepts fully and partially classified questions", () => {
    const taxonomy = makeTaxonomy();
    expect(
      validateQuestionClassification(taxonomy, {
        subject_id: "subject-a",
        topic_id: "topic-a",
        subtopic_id: "subtopic-a",
        competency_id: "competency-a",
      }),
    ).toEqual([]);
    expect(validateQuestionClassification(taxonomy, { subject_id: "subject-a" })).toEqual([]);
  });

  it("reports invalid subject, topic, subtopic, and competency references", () => {
    const taxonomy = makeTaxonomy();
    expect(validateQuestionClassification(taxonomy, { subject_id: "missing" })).toContain(
      'Unknown subject ID "missing"',
    );
    expect(
      validateQuestionClassification(taxonomy, {
        subject_id: "subject-a",
        topic_id: "missing",
      }).join("\n"),
    ).toContain('Topic ID "missing" does not belong');
    expect(
      validateQuestionClassification(taxonomy, {
        subject_id: "subject-a",
        topic_id: "topic-a",
        subtopic_id: "missing",
      }).join("\n"),
    ).toContain('Subtopic ID "missing" does not belong');
    expect(
      validateQuestionClassification(taxonomy, {
        subject_id: "subject-a",
        competency_id: "missing",
      }).join("\n"),
    ).toContain('Competency ID "missing" does not belong');
  });
});

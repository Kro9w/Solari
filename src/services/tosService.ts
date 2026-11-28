export type TosSubtopic = {
  id: string;
  name: string;
  order: number;
  question_allocation: number;
};

export type TosTopic = {
  id: string;
  name: string;
  order: number;
  question_allocation: number;
  subtopics: TosSubtopic[];
};

export type TosCompetency = {
  id: string;
  topic_id: string | null;
  name: string;
  question_allocation: number;
  order: number;
};

export type TosSubject = {
  id: string;
  name: string;
  order: number;
  question_allocation: number;
  topics: TosTopic[];
  competencies: TosCompetency[];
  competency_allocation_status?: "complete" | "inconsistent_source";
};

export type Taxonomy = {
  schema_version: string;
  metadata: {
    id: string;
    name: string;
    version: string;
    effective_date: string | null;
    description: string;
    total_questions: number;
  };
  subjects: TosSubject[];
};

export type TosManifest = {
  active_version: string;
  active_file: string;
};

export type TosLoadResult =
  | { ok: true; taxonomy: Taxonomy; source: string; warnings: string[] }
  | { ok: false; kind: "unavailable" | "invalid"; error: string; source?: string };

export type QuestionClassification = {
  subject_id: string;
  topic_id?: string;
  subtopic_id?: string;
  competency_id?: string;
};

const SUPPORTED_SCHEMA_VERSIONS = new Set(["1.0.0"]);
let activeTaxonomy: Taxonomy | null = null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function requiredString(record: Record<string, unknown>, field: string, context: string): string {
  const value = record[field];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${context}: "${field}" must be a non-empty string`);
  }
  return value;
}

function requiredInteger(record: Record<string, unknown>, field: string, context: string): number {
  const value = record[field];
  if (!isNonNegativeInteger(value)) {
    throw new Error(`${context}: "${field}" must be a non-negative integer`);
  }
  return value;
}

export function validateTaxonomy(value: unknown): Taxonomy {
  if (!isRecord(value)) throw new Error("Configuration must be a JSON object");

  const schemaVersion = requiredString(value, "schema_version", "Configuration");
  if (!SUPPORTED_SCHEMA_VERSIONS.has(schemaVersion)) {
    throw new Error(`Unsupported schema version "${schemaVersion}"`);
  }
  if (!isRecord(value.metadata)) throw new Error("Configuration: missing metadata object");

  const metadataRecord = value.metadata;
  const metadata = {
    id: requiredString(metadataRecord, "id", "Metadata"),
    name: requiredString(metadataRecord, "name", "Metadata"),
    version: requiredString(metadataRecord, "version", "Metadata"),
    effective_date:
      metadataRecord.effective_date === null ||
      typeof metadataRecord.effective_date === "string"
        ? metadataRecord.effective_date
        : (() => {
            throw new Error("Metadata: \"effective_date\" must be a string or null");
          })(),
    description: requiredString(metadataRecord, "description", "Metadata"),
    total_questions: requiredInteger(metadataRecord, "total_questions", "Metadata"),
  };

  if (!Array.isArray(value.subjects) || value.subjects.length === 0) {
    throw new Error("Configuration: \"subjects\" must contain at least one subject");
  }

  const subjectIds = new Set<string>();
  const topicIds = new Set<string>();
  const subtopicIds = new Set<string>();
  const competencyIds = new Set<string>();
  const subjects: TosSubject[] = [];

  for (let subjectIndex = 0; subjectIndex < value.subjects.length; subjectIndex++) {
    const rawSubject = value.subjects[subjectIndex];
    const subjectContext = `Subject[${subjectIndex}]`;
    if (!isRecord(rawSubject)) throw new Error(`${subjectContext} must be an object`);

    const subjectId = requiredString(rawSubject, "id", subjectContext);
    if (subjectIds.has(subjectId)) throw new Error(`Duplicate subject ID "${subjectId}"`);
    subjectIds.add(subjectId);

    const topics: TosTopic[] = [];
    if (!Array.isArray(rawSubject.topics) || rawSubject.topics.length === 0) {
      throw new Error(`${subjectContext}: "topics" must contain at least one topic`);
    }

    for (let topicIndex = 0; topicIndex < rawSubject.topics.length; topicIndex++) {
      const rawTopic = rawSubject.topics[topicIndex];
      const topicContext = `${subjectContext}.Topic[${topicIndex}]`;
      if (!isRecord(rawTopic)) throw new Error(`${topicContext} must be an object`);

      const topicId = requiredString(rawTopic, "id", topicContext);
      if (topicIds.has(topicId)) throw new Error(`Duplicate topic ID "${topicId}"`);
      topicIds.add(topicId);

      const subtopics: TosSubtopic[] = [];
      if (!Array.isArray(rawTopic.subtopics) || rawTopic.subtopics.length === 0) {
        throw new Error(`${topicContext}: "subtopics" must contain at least one subtopic`);
      }

      for (let subtopicIndex = 0; subtopicIndex < rawTopic.subtopics.length; subtopicIndex++) {
        const rawSubtopic = rawTopic.subtopics[subtopicIndex];
        const subtopicContext = `${topicContext}.Subtopic[${subtopicIndex}]`;
        if (!isRecord(rawSubtopic)) throw new Error(`${subtopicContext} must be an object`);
        const subtopicId = requiredString(rawSubtopic, "id", subtopicContext);
        if (subtopicIds.has(subtopicId)) throw new Error(`Duplicate subtopic ID "${subtopicId}"`);
        subtopicIds.add(subtopicId);
        subtopics.push({
          id: subtopicId,
          name: requiredString(rawSubtopic, "name", subtopicContext),
          order: requiredInteger(rawSubtopic, "order", subtopicContext),
          question_allocation: requiredInteger(rawSubtopic, "question_allocation", subtopicContext),
        });
      }

      const topicAllocation = requiredInteger(rawTopic, "question_allocation", topicContext);
      const subtopicSum = subtopics.reduce((sum, subtopic) => sum + subtopic.question_allocation, 0);
      if (subtopicSum !== topicAllocation) {
        throw new Error(`${topicContext}: subtopic allocations sum to ${subtopicSum}, not topic allocation ${topicAllocation}`);
      }

      topics.push({
        id: topicId,
        name: requiredString(rawTopic, "name", topicContext),
        order: requiredInteger(rawTopic, "order", topicContext),
        question_allocation: topicAllocation,
        subtopics,
      });
    }

    const subjectAllocation = requiredInteger(rawSubject, "question_allocation", subjectContext);
    const topicSum = topics.reduce((sum, topic) => sum + topic.question_allocation, 0);
    if (topicSum !== subjectAllocation) {
      throw new Error(`${subjectContext}: topic allocations sum to ${topicSum}, not subject allocation ${subjectAllocation}`);
    }

    const rawCompetencies = rawSubject.competencies;
    if (rawCompetencies !== undefined && !Array.isArray(rawCompetencies)) {
      throw new Error(`${subjectContext}: "competencies" must be an array when present`);
    }

    const competencies: TosCompetency[] = [];
    for (let competencyIndex = 0; competencyIndex < (rawCompetencies ?? []).length; competencyIndex++) {
      const rawCompetency = (rawCompetencies as unknown[])[competencyIndex];
      const competencyContext = `${subjectContext}.Competency[${competencyIndex}]`;
      if (!isRecord(rawCompetency)) throw new Error(`${competencyContext} must be an object`);

      const competencyId = requiredString(rawCompetency, "id", competencyContext);
      if (competencyIds.has(competencyId)) throw new Error(`Duplicate competency ID "${competencyId}"`);
      competencyIds.add(competencyId);

      const topicId =
        rawCompetency.topic_id === null || rawCompetency.topic_id === undefined
          ? null
          : requiredString(rawCompetency, "topic_id", competencyContext);
      if (topicId !== null && !topics.some((topic) => topic.id === topicId)) {
        throw new Error(`${competencyContext}: topic_id "${topicId}" does not belong to subject "${subjectId}"`);
      }

      competencies.push({
        id: competencyId,
        topic_id: topicId,
        name: requiredString(rawCompetency, "name", competencyContext),
        question_allocation: requiredInteger(rawCompetency, "question_allocation", competencyContext),
        order: requiredInteger(rawCompetency, "order", competencyContext),
      });
    }

    const competencyStatus = rawSubject.competency_allocation_status;
    if (
      competencyStatus !== undefined &&
      competencyStatus !== "complete" &&
      competencyStatus !== "inconsistent_source"
    ) {
      throw new Error(`${subjectContext}: unsupported "competency_allocation_status"`);
    }

    if (competencies.length > 0 && competencyStatus !== "inconsistent_source") {
      const competencySum = competencies.reduce((sum, competency) => sum + competency.question_allocation, 0);
      if (competencySum !== subjectAllocation) {
        throw new Error(`${subjectContext}: competency allocations sum to ${competencySum}, not subject allocation ${subjectAllocation}`);
      }
    }

    subjects.push({
      id: subjectId,
      name: requiredString(rawSubject, "name", subjectContext),
      order: requiredInteger(rawSubject, "order", subjectContext),
      question_allocation: subjectAllocation,
      topics,
      competencies,
      competency_allocation_status:
        competencyStatus as "complete" | "inconsistent_source" | undefined,
    });
  }

  const subjectSum = subjects.reduce((sum, subject) => sum + subject.question_allocation, 0);
  if (subjectSum !== metadata.total_questions) {
    throw new Error(`Subject allocations sum to ${subjectSum}, not declared examination total ${metadata.total_questions}`);
  }

  return { schema_version: schemaVersion, metadata, subjects };
}

export function validateQuestionClassification(
  taxonomy: Taxonomy,
  classification: QuestionClassification | undefined,
): string[] {
  if (!classification) return [];
  const errors: string[] = [];
  const subject = taxonomy.subjects.find((item) => item.id === classification.subject_id);
  if (!subject) {
    errors.push(`Unknown subject ID "${classification.subject_id}"`);
    return errors;
  }

  if (classification.topic_id) {
    const topic = subject.topics.find((item) => item.id === classification.topic_id);
    if (!topic) {
      errors.push(`Topic ID "${classification.topic_id}" does not belong to subject "${subject.id}"`);
    } else if (classification.subtopic_id) {
      if (!topic.subtopics.some((item) => item.id === classification.subtopic_id)) {
        errors.push(`Subtopic ID "${classification.subtopic_id}" does not belong to topic "${topic.id}"`);
      }
    }
  } else if (classification.subtopic_id) {
    errors.push("A subtopic classification requires a topic ID");
  }

  if (classification.competency_id) {
    const competency = subject.competencies.find((item) => item.id === classification.competency_id);
    if (!competency) {
      errors.push(`Competency ID "${classification.competency_id}" does not belong to subject "${subject.id}"`);
    } else if (
      competency.topic_id &&
      classification.topic_id &&
      competency.topic_id !== classification.topic_id
    ) {
      errors.push(`Competency "${competency.id}" is associated with topic "${competency.topic_id}", not "${classification.topic_id}"`);
    }
  }

  return errors;
}

export async function loadActiveTos(baseUrl = "/"): Promise<TosLoadResult> {
  let failureKind: "unavailable" | "invalid" = "unavailable";
  activeTaxonomy = null;
  try {
    const manifestUrl = `${baseUrl}data/tos/manifest.txt`;
    const manifestResponse = await fetch(manifestUrl);
    if (!manifestResponse.ok) throw new Error(`Could not load manifest (HTTP ${manifestResponse.status})`);
    failureKind = "invalid";
    let manifest: unknown;
    try {
      manifest = JSON.parse(await manifestResponse.text());
    } catch (error) {
      throw new Error(`Malformed manifest JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!isRecord(manifest)) throw new Error("Manifest must be a JSON object");

    const activeFile = requiredString(manifest, "active_file", "Manifest");
    requiredString(manifest, "active_version", "Manifest");
    if (!/^lle-tos-v[0-9][A-Za-z0-9.-]*\.txt$/.test(activeFile)) {
      throw new Error(`Manifest: invalid active file name "${activeFile}"`);
    }

    failureKind = "unavailable";
    const configResponse = await fetch(`${baseUrl}data/tos/${activeFile}`);
    if (!configResponse.ok) throw new Error(`Could not load active TOS "${activeFile}" (HTTP ${configResponse.status})`);
    failureKind = "invalid";
    let raw: unknown;
    try {
      raw = JSON.parse(await configResponse.text());
    } catch (error) {
      throw new Error(`Malformed TOS JSON in "${activeFile}": ${error instanceof Error ? error.message : String(error)}`);
    }

    const taxonomy = validateTaxonomy(raw);
    if (taxonomy.metadata.version !== (manifest.active_version as string)) {
      throw new Error(`Manifest version "${manifest.active_version as string}" does not match TOS metadata version "${taxonomy.metadata.version}"`);
    }

    const warnings: string[] = [];
    taxonomy.subjects.forEach((subject) => {
      if (subject.competency_allocation_status === "inconsistent_source") {
        const competencySum = subject.competencies.reduce(
          (sum, competency) => sum + competency.question_allocation,
          0,
        );
        warnings.push(
          `Subject "${subject.name}" has a source competency breakdown that totals ${competencySum}, not its ${subject.question_allocation}-question subject allocation.`,
        );
      }
    });

    activeTaxonomy = taxonomy;
    return { ok: true, taxonomy, source: activeFile, warnings };
  } catch (error) {
    return {
      ok: false,
      kind: failureKind,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function getActiveTaxonomy(): Taxonomy | null {
  return activeTaxonomy;
}

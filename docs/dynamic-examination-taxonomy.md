# Dynamic Examination Taxonomy System

## Architecture

The LLE Table of Specifications is external configuration data. The application loads and validates it through `src/services/tosService.ts`; React components do not contain subject, topic, subtopic, or competency lists.

The active manifest is `public/data/tos/manifest.txt`, and versioned configurations are stored as JSON in `.txt` files under `public/data/tos/`.

## Configuration format

Each configuration has:

- `schema_version`: the JSON schema format.
- `metadata`: stable configuration ID, revision version, effective date, description, and declared total.
- `subjects`: ordered subject objects.
- Subject and topic objects: stable IDs, names, order, and question allocations.
- Topic objects: nested subtopics.
- Subject objects: optional competency arrays. An empty array explicitly means no competency breakdown was supplied.

Stable IDs are the persistent references used by questions and examination snapshots. Names may change without changing IDs.

## Activating a revision

1. Copy the active JSON to a new `lle-tos-vN.txt` file.
2. Preserve stable IDs for unchanged classifications.
3. Assign new IDs for genuinely new classifications.
4. Update allocations and metadata.
5. Update `manifest.txt` with the new active filename and TOS revision.
6. Deploy both files and verify the application loader reports no structural errors.

The loader rejects malformed JSON, unsupported schema versions, duplicate IDs, broken references, and allocation mismatches. An invalid active configuration is not activated.

## Question classification

Existing question text remains supported. An optional `C:` line can follow a question and contain a JSON classification:

```text
C: {"subject_id":"cataloging-classification","topic_id":"descriptive-cataloging","subtopic_id":"aacr2r","competency_id":"aacr2r-descriptive-rules"}
```

Only IDs should be stored. Existing questions without `C:` remain unclassified and continue to load and score normally.

## Examination history

When a new attempt starts, the application retains the active TOS version and a compact taxonomy snapshot in the examination session and final result. Existing answer evaluation and question randomization are unchanged.

## Compatibility

No existing question fields or answer formats are changed. The migration adds optional `tos_version` and `tos_snapshot` columns to examination tables and does not delete or rewrite records.

## Source inconsistencies

The supplied TOS transcription flags competency allocation status for subjects that have a source-level inconsistency:

- Selection and Acquisition of Multimedia Sources of Information: supplied competency entries total 102 questions, while the subject allocation is 100.
- Indexing and Abstracting: supplied competency entries total 104 questions, while the subject allocation is 100.

The entries are preserved exactly rather than silently modified. These subjects retain `competency_allocation_status: "inconsistent_source"` so the loader reports a warning while preserving the authoritative transcription.

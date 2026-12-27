// A budget entity as the number code reads it: the JSON object desktop wrote, with its id and type. The same shape as
// the sync's Entity, written out here so the numbers do not depend on the sync.
export type Entity = { entityId: string; entityType: string; [key: string]: unknown };

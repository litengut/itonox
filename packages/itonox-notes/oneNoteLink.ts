export type OneNoteLink = {
  siteUrl: string;
  notebookId: string;
  notebookName: string;
  sectionPath: string;
  sectionName: string;
  groupPath: string[];
  pageId: string;
  revision: string;
  baselineText: Record<string, string>;
  lastSyncedAt?: number;
  conflictOf?: string;
  conflictSummary?: string;
};

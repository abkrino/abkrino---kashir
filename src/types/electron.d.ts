export {};
declare global {
  interface Window {
    electronAPI?: {
      getMachineId(): string;
    };
    kashirAnnouncer?: {
      list(): Promise<AnnouncementItem[]>;
      create(payload: { title: string; text: string }): Promise<AnnouncementItem>;
      cancel(): Promise<boolean>;
      audioUrl(id: string): Promise<string>;
      reorder(orderedIds: string[]): Promise<AnnouncementItem[]>;
      remove(id: string): Promise<boolean>;
    };
  }
  interface AnnouncementItem {
    id: string;
    title: string;
    text: string;
    fileName: string;
    createdAt: string;
  }
}

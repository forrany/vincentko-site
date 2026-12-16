export interface Comment {
  id: string;
  parentId: string | null;
  nick: string;
  body: string;
  createdAt: number;
  isOwner: boolean;
  replies: Comment[];
}

export interface CommentPage {
  items: Comment[];
  nextCursor: string | null;
}

export const REPLY_PAGE_SIZE = 10;

export interface ConversationTurn {
  role: 'agent' | 'candidate';
  text: string;
  timestamp: string;
}

export function userRoom(userId: string): string {
  return `user:${userId}`;
}

export function groupRoom(groupId: string): string {
  return `group:${groupId}`;
}

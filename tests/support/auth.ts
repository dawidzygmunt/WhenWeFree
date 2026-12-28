let userId: string | null = null;

export const signIn = (clerkId: string | null) => {
  userId = clerkId;
};
export const currentUserId = () => userId;

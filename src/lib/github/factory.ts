import { createGitHubClient, type GitHubClient } from "@/lib/github/client";

/** Builds a GitHub client for a token using the real `fetch`. */
export function instanceGitHubClient(token: string): GitHubClient {
  return createGitHubClient({ token });
}

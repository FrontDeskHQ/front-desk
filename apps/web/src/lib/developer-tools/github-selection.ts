export const toggleRepositorySelection = (
  selectedRepositories: readonly string[],
  repository: string
): string[] =>
  selectedRepositories.includes(repository)
    ? selectedRepositories.filter((selected) => selected !== repository)
    : [...selectedRepositories, repository];

export const buildRepositoryBackfillPayload = ({
  allRepositories,
  selectedRepositories,
}: {
  allRepositories: boolean;
  selectedRepositories: readonly string[];
}):
  | { allRepositories: true }
  | { allRepositories: false; repositories: string[] } => {
  if (allRepositories) {
    return { allRepositories: true };
  }

  return {
    allRepositories: false,
    repositories: [...new Set(selectedRepositories)].toSorted(),
  };
};

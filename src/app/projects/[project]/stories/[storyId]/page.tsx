import { ProjectBoardPage } from "@/components/board/project-board-page";

export const dynamic = "force-dynamic";

export default async function Page({
  params,
}: {
  params: Promise<{ project: string; storyId: string }>;
}) {
  const { project, storyId } = await params;
  return (
    <ProjectBoardPage projectSlug={project} selectedStoryId={storyId} />
  );
}

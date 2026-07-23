import { ProjectBoardPage } from "@/components/board/project-board-page";

export const dynamic = "force-dynamic";

export default async function Page({
  params,
}: {
  params: Promise<{ project: string }>;
}) {
  const { project } = await params;
  return <ProjectBoardPage projectSlug={project} />;
}

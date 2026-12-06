import { Block } from "@/src/ui/parts";
import type { ProjectDetail } from "../queries";
import type { Project } from "../types";
import { Environments } from "./Environments";
import { RepositoriesTab } from "./RepositoriesTab";

/**
 * Part Apps und Umgebungen of the project's file (structure plan 3.5): where the code lives and where it runs. The
 * environments first, since that is what one looks at; the repositories and the way to attach another below.
 */
export function AppsTab({ project, data }: { project: Project; data: ProjectDetail }) {
  return (
    <>
      <Block
        id="umgebungen"
        title="Umgebungen"
        hint="Je App Produktion, Dev und die Vorschauen offener Pull Requests, mit dem laufenden Stand und den Tickets, die er brachte. Ausgeliefert wird in der CI des Repositories. Produktion und Dev bleiben; eine Vorschau lebt, solange ihr Pull Request offen ist."
      >
        <Environments data={data.environments} previews={data.previews} />
      </Block>
      <RepositoriesTab project={project} connections={data.connections} canManage={data.canManage} />
    </>
  );
}

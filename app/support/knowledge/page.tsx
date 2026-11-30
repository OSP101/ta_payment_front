import SupportKnowledgeWorkspace from "../../features/support/SupportKnowledge";
export default async function KnowledgePage({searchParams}:{searchParams:Promise<{manage?:string}>}){const params=await searchParams;return <SupportKnowledgeWorkspace mode={params.manage==="1"?"manage":"public"}/>;}

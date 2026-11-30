import SupportKnowledgeWorkspace from "../../../features/support/SupportKnowledge";
export default async function KnowledgeArticle({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{manage?:string}>}){const {id}=await params;const query=await searchParams;return <SupportKnowledgeWorkspace articleId={id} mode={query.manage==="1"?"manage":"public"}/>;}

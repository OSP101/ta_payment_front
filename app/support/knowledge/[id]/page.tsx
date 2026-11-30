import SupportKnowledgeWorkspace from "../../../features/support/SupportKnowledge";
export default async function KnowledgeArticle({params}:{params:Promise<{id:string}>}){const {id}=await params;return <SupportKnowledgeWorkspace articleId={id}/>;}

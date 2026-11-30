import SupportGuides from "../../../features/support/SupportGuides";
export default async function GuidePage({params}:{params:Promise<{id:string}>}){const {id}=await params;return <SupportGuides id={id}/>;}

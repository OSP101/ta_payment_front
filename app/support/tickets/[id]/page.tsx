import SupportWorkspace from "../../../features/support/SupportWorkspace";
export default async function SupportTicketPage({ params }: { params: Promise<{ id: string }> }) {
 const { id } = await params;
 return <SupportWorkspace ticketId={id} />;
}

import Table from "@/components/Table";
import { normaliseCode } from "@/lib/ids";

export const dynamic = "force-dynamic";

export default async function RoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <Table code={normaliseCode(code)} />;
}

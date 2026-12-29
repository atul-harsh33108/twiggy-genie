import GroupJoinClient from '@/components/GroupJoinClient';

export default async function GroupOrderPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <GroupJoinClient code={code} />;
}

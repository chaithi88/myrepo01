import { DelegatePassView } from '../../../components/DelegatePassView';

export const dynamic = 'force-dynamic';

type PageProps = {
  params: Promise<{ token: string }>;
};

export default async function DelegateTokenPage({ params }: PageProps) {
  const { token } = await params;
  const claimToken = decodeURIComponent(token);

  return <DelegatePassView claimToken={claimToken} />;
}

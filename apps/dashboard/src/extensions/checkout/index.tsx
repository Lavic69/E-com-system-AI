import { api, defineDashboardExtension, Page, PageBlock, PageLayout, PageTitle, useChannel, usePermissions } from '@vendure/dashboard';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PaymentsView, type CheckoutOrder } from './payments';

const ORDERS = `query CheckoutOrders { checkoutOrders(take: 100) {
  orderId orderCode orderState totalMinor currencyCode customerEmail orderPlacedAt environment
  reservation { state expiresAt resolvedAt }
  attempts { id state amountMinor currencyCode methodCode incident errorCode providerPaymentId vendurePaymentId createdAt observedAt }
  confirmation { state attempts sentAt evidenceRef errorCode }
} }`;

function PaymentsPage() {
  const { hasPermissions } = usePermissions();
  const { activeChannel } = useChannel();
  const allowed = hasPermissions(['ReadOrder']);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['checkout-orders', activeChannel?.id],
    queryFn: () => api.query<{ checkoutOrders: CheckoutOrder[] }>(ORDERS),
    enabled: allowed,
    retry: false,
  });
  // L’état affiché vient toujours d’une relecture du serveur, jamais de la réponse de l’action.
  async function act(document: string, variables?: Record<string, unknown>) {
    setBusy(true); setActionError(null);
    try { await api.mutate(document, variables ?? {}); }
    catch { setActionError('L’action n’a pas abouti. Un appel est peut-être déjà en cours pour ce paiement : actualisez dans quelques secondes.'); }
    finally { await query.refetch(); setBusy(false); }
  }
  return (
    <Page pageId="checkout-payments">
      <PageTitle>Paiements</PageTitle>
      <PageLayout>
        <PageBlock column="full" blockId="checkout-orders">
          <PaymentsView
            orders={query.data?.checkoutOrders ?? []}
            loading={query.isPending}
            error={query.isError}
            allowed={allowed}
            canAct={hasPermissions(['UpdateOrder'])}
            refreshing={query.isFetching}
            busy={busy}
            actionError={actionError}
            onRefresh={() => void query.refetch()}
            onCancel={attemptId => void act('mutation CancelCheckoutPayment($id: ID!) { cancelCheckoutPayment(attemptId: $id) { id state } }', { id: attemptId })}
            onCheck={() => void act('mutation RunCheckoutMaintenance { runCheckoutMaintenance { reconciled expired notified } }')}
          />
        </PageBlock>
      </PageLayout>
    </Page>
  );
}

defineDashboardExtension({
  routes: [
    {
      path: '/checkout-payments',
      component: () => <PaymentsPage />,
      navMenuItem: { sectionId: 'sales', title: 'Paiements', requiresPermission: ['ReadOrder'] },
    },
  ],
});

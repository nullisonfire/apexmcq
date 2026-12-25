import { LocalizedText as L } from '../components/LocalizedText';
import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  FileText,
  Receipt,
  Ticket,
  Upload,
  XCircle,
} from 'lucide-react';
import { PublicFooter, PublicHeader, StudentShell } from '../components/AppShells';
import { EmptyState } from '../components/CommonUI';
import { Button, SegmentedControl, StatusIndicator } from '../components/DesignSystem';
import { usePlatform } from '../context/PlatformContext';
import {
  createNotification,
  fetchCollection,
  fetchDocById,
  getAuthHeaders,
  makeId,
  redeemAccessVoucherAtomic,
  saveEntityDoc,
  uploadReceiptOrImage,
} from '../services/firestoreService';
import {
  reserveVoucherServerSide,
  validatePaymentServerSide,
} from '../services/securityApi';
import {
  calculateSubscriptionExpiry,
  isSubscriptionActive,
  validateAccessVoucher,
} from '../utils/platformLogic';
import type {
  OrderRecord,
  PaymentMethod,
  PaymentRecord,
  SubscriptionPlan,
  VoucherRecord,
  VoucherRedemption,
} from '../types/platform';

export function PlansPage() {
  const { plans, classes, firebaseUser, navigate, notify, refreshAllData } = usePlatform();
  const [scopeTab, setScopeTab] = useState<'all' | 'full' | 'class'>('all');
  const [voucherCode, setVoucherCode] = useState('');
  const [creatingPlanId, setCreatingPlanId] = useState<string | null>(null);

  const visiblePlans = plans.filter(
    (p) => p.active && (scopeTab === 'all' || p.accessScope === scopeTab)
  );

  const handleCreateOrder = async (plan: SubscriptionPlan) => {
    if (!firebaseUser) {
      notify('info', 'Please sign in with Google to purchase a subscription plan.');
      navigate('/login');
      return;
    }

    setCreatingPlanId(plan.id);
    try {
      let matchedVoucher: VoucherRecord | null = null;
      let userRedemptionCount = 0;

      if (voucherCode.trim()) {
        const vouchers = await fetchCollection<VoucherRecord>(
          'vouchers',
          [['code', '==', voucherCode.trim().toUpperCase()]],
          1
        );
        matchedVoucher = vouchers[0] ?? null;
        if (!matchedVoucher) {
          notify('error', `Discount voucher "${voucherCode.trim().toUpperCase()}" was not found.`);
          setCreatingPlanId(null);
          return;
        }
        const redemptions = await fetchCollection<VoucherRedemption>('voucher_redemptions', [
          ['userId', '==', firebaseUser.uid],
        ]);
        userRedemptionCount = redemptions.filter((r) => r.voucherId === matchedVoucher!.id).length;
      }

      const headers = await getAuthHeaders('POST', '/api/orders/calculate');
      const calcRes = await fetch('/api/orders/calculate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          planId: plan.id,
          planPrice: plan.price,
          promotionalPrice: plan.promotionalPrice,
          accessScope: plan.accessScope,
          classId: plan.classId,
          voucher: matchedVoucher,
          userRedemptionCount,
        }),
      });
      const calcData = (await calcRes.json()) as {
        orderNo?: string;
        originalPrice?: number;
        discountAmount?: number;
        finalAmount?: number;
        voucherError?: string;
        error?: string;
      };

      if (!calcRes.ok || !calcData.orderNo) {
        throw new Error(calcData.error || 'Server failed to calculate order pricing.');
      }
      if (calcData.voucherError) {
        notify('error', calcData.voucherError);
        setCreatingPlanId(null);
        return;
      }

      const orderId = calcData.orderNo;
      await saveEntityDoc(
        'orders',
        orderId,
        {
          id: orderId,
          orderNo: calcData.orderNo,
          userId: firebaseUser.uid,
          userEmail: firebaseUser.email || '',
          planId: plan.id,
          planName: plan.name,
          accessScope: plan.accessScope,
          ...(plan.classId ? { classId: plan.classId } : {}),
          durationMonths: plan.durationMonths,
          originalPrice: calcData.originalPrice ?? plan.price,
          discountAmount: calcData.discountAmount ?? 0,
          finalAmount: calcData.finalAmount ?? plan.price,
          ...(matchedVoucher ? { voucherCode: matchedVoucher.code } : {}),
          status: 'pending_payment',
        },
        true
      );

      await refreshAllData();
      notify('success', `Order ${calcData.orderNo} created with server-verified pricing.`);
      navigate(`/order/${calcData.orderNo}`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Order creation failed.';
      notify('error', msg);
    } finally {
      setCreatingPlanId(null);
    }
  };

  const inner = (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-4 sm:p-5">
        <SegmentedControl
          ariaLabel="Filter subscription plans by access scope"
          value={scopeTab}
          onChange={setScopeTab}
          options={[
            { id: 'all', label: 'All Plans' },
            { id: 'full', label: 'Full-Platform' },
            { id: 'class', label: 'Class-Specific' },
          ]}
        />

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Ticket className="w-4 h-4 text-slate-400 shrink-0" />
          <input
            type="text"
            placeholder="Voucher code (e.g. APEX20)"
            value={voucherCode}
            onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
            className="min-h-[42px] px-3 py-2 text-xs font-mono uppercase placeholder:normal-case rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-full sm:w-64"
          />
        </div>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {visiblePlans.map((plan) => {
          const effective = plan.promotionalPrice ?? plan.price;
          const clsName = plan.classId
            ? classes.find((c) => c.id === plan.classId)?.name || plan.classId
            : 'All Paid Classes (1–12)';
          const isFull = plan.accessScope === 'full';
          return (
            <div
              key={plan.id}
              className={`bg-[var(--bg-surface)] border rounded-xl p-6 flex flex-col justify-between transition-colors ${
                isFull
                  ? 'border-sky-600/60 dark:border-sky-500/60'
                  : 'border-[var(--border-hairline)] hover:border-sky-400/60'
              }`}
            >
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isFull ? 'Full Platform' : clsName} · {plan.durationMonths}{' '}
                  {plan.durationMonths === 1 ? 'Month' : 'Months'}
                </p>
                <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100 mt-1">
                  {plan.name}
                </h2>
                <div className="mt-4 flex items-baseline gap-2">
                  <span className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    ৳{effective}
                  </span>
                  {plan.promotionalPrice && plan.promotionalPrice < plan.price && (
                    <span className="text-sm font-mono tabular-nums line-through text-slate-400">
                      ৳{plan.price}
                    </span>
                  )}
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-3 leading-relaxed">
                  {plan.description}
                </p>
              </div>
              <Button
                fullWidth
                variant={isFull ? 'primary' : 'secondary'}
                loading={creatingPlanId === plan.id}
                onClick={() => handleCreateOrder(plan)}
                className="mt-6"
              >
                {creatingPlanId === plan.id ? 'Creating Order…' : 'Create Order & Pay'}
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );

  if (firebaseUser) {
    return (
      <StudentShell
        title="Subscription Plans"
        breadcrumb="Monetization / Plans"
        actions={
          <button
            type="button"
            onClick={() => navigate('/redeem-voucher')}
            className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold whitespace-nowrap"
          >
            Have an Access Voucher?
          </button>
        }
      >
        {inner}
      </StudentShell>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
      <PublicHeader />
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-bold font-display text-slate-900 dark:text-slate-100">
            Subscription Plans & Pricing
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5">
            Choose a Class-Specific Pass or unlock every class with a Full-Platform Subscription.
          </p>
        </div>
        {inner}
      </main>
      <PublicFooter />
    </div>
  );
}

export function OrderPaymentPage({ orderNo }: { orderNo: string }) {
  const { orders, payments, paymentAccounts, plans, firebaseUser, refreshAllData, navigate, notify } = usePlatform();
  const [loadedOrder, setLoadedOrder] = useState<OrderRecord | null>(null);
  const [loading, setLoading] = useState(true);

  const activeAccounts = useMemo(() => paymentAccounts.filter((a) => a.active), [paymentAccounts]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>(activeAccounts[0]?.id || '');
  const selectedAccount = activeAccounts.find((a) => a.id === selectedAccountId) || activeAccounts[0];

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    selectedAccount?.supportedMethods[0] || 'bKash'
  );
  const [senderNumber, setSenderNumber] = useState('');
  const [txId, setTxId] = useState('');
  const [bankName, setBankName] = useState('');
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [orderVoucherCode, setOrderVoucherCode] = useState('');
  const [applyingVoucher, setApplyingVoucher] = useState(false);

  useEffect(() => {
    if (selectedAccount && !selectedAccount.supportedMethods.includes(paymentMethod)) {
      setPaymentMethod(selectedAccount.supportedMethods[0] || 'bKash');
    }
  }, [paymentMethod, selectedAccount]);

  useEffect(() => {
    let active = true;
    const local = orders.find((o) => o.orderNo === orderNo || o.id === orderNo);
    if (local) {
      setLoadedOrder(local);
      setLoading(false);
      return;
    }
    void fetchDocById<OrderRecord>('orders', orderNo)
      .then((docItem) => {
        if (active) setLoadedOrder(docItem);
      })
      .catch(() => {
        if (active) setLoadedOrder(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [orderNo, orders]);

  const relatedPayments = payments.filter((p) => p.orderNo === orderNo || p.orderId === loadedOrder?.id);

  const handleApplyOrderVoucher = async () => {
    if (!firebaseUser || !loadedOrder) return;
    if (loadedOrder.status !== 'pending_payment') {
      notify('error', 'Voucher codes can only be applied before payment is submitted.');
      return;
    }
    const cleanCode = orderVoucherCode.trim().toUpperCase();
    if (!cleanCode) {
      notify('error', 'Enter a voucher code first.');
      return;
    }
    const plan = plans.find((item) => item.id === loadedOrder.planId);
    if (!plan) {
      notify('error', 'The original subscription plan could not be found. Please contact support.');
      return;
    }

    setApplyingVoucher(true);
    try {
      const vouchers = await fetchCollection<VoucherRecord>(
        'vouchers',
        [['code', '==', cleanCode], ['active', '==', true]],
        1
      );
      const voucher = vouchers[0];
      if (!voucher) throw new Error('This voucher code was not found.');

      const redemptions = await fetchCollection<VoucherRedemption>('voucher_redemptions', [
        ['userId', '==', firebaseUser.uid],
      ]);
      const userRedemptionCount = redemptions.filter((item) => item.voucherId === voucher.id).length;

      const headers = await getAuthHeaders('POST', '/api/orders/calculate');
      const response = await fetch('/api/orders/calculate', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          planId: plan.id,
          planPrice: plan.price,
          promotionalPrice: plan.promotionalPrice,
          accessScope: plan.accessScope,
          classId: plan.classId,
          voucher,
          userRedemptionCount,
        }),
      });
      const result = (await response.json()) as {
        originalPrice?: number;
        discountAmount?: number;
        finalAmount?: number;
        voucherError?: string;
        error?: string;
      };
      if (!response.ok) throw new Error(result.error || 'Could not calculate the voucher discount.');
      if (result.voucherError) throw new Error(result.voucherError);
      if (
        typeof result.originalPrice !== 'number' ||
        typeof result.discountAmount !== 'number' ||
        typeof result.finalAmount !== 'number'
      ) {
        throw new Error('The server returned an invalid voucher calculation.');
      }

      const updatedOrder: OrderRecord = {
        ...loadedOrder,
        originalPrice: result.originalPrice,
        discountAmount: result.discountAmount,
        finalAmount: result.finalAmount,
        voucherCode: voucher.code,
      };
      await saveEntityDoc(
        'orders',
        loadedOrder.id,
        {
          originalPrice: result.originalPrice,
          discountAmount: result.discountAmount,
          finalAmount: result.finalAmount,
          voucherCode: voucher.code,
        },
        false
      );
      setLoadedOrder(updatedOrder);
      await refreshAllData();
      notify('success', `Voucher ${voucher.code} applied. New payable amount: ৳${result.finalAmount}.`);
    } catch (error) {
      notify('error', error instanceof Error ? error.message : 'Could not apply voucher.');
    } finally {
      setApplyingVoucher(false);
    }
  };

  const handlePaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !loadedOrder || !selectedAccount) return;
    if (!senderNumber.trim() || !txId.trim()) {
      notify('error', 'Sender account number and Transaction ID are required.');
      return;
    }

    // Prevent duplicate transaction submission in user's history
    const normalizedTx = txId.trim().toUpperCase();
    if (payments.some((p) => p.transactionId.toUpperCase() === normalizedTx && p.status !== 'rejected')) {
      notify('error', 'This Transaction ID has already been submitted.');
      return;
    }

    setSubmitting(true);
    try {
      // Server-side global duplicate TxID & payable amount verification
      await validatePaymentServerSide({
        orderNo: loadedOrder.orderNo,
        transactionId: normalizedTx,
        amountPaid: loadedOrder.finalAmount,
        expectedAmount: loadedOrder.finalAmount,
      });

      let receiptUrl: string | undefined;
      if (receiptFile) {
        if (receiptFile.size > 4 * 1024 * 1024) {
          throw new Error('Receipt file must be under 4 MB.');
        }
        receiptUrl = await uploadReceiptOrImage(receiptFile, 'receipts');
      }

      const payId = makeId('pay');
      await saveEntityDoc(
        'payments',
        payId,
        {
          id: payId,
          orderId: loadedOrder.id,
          orderNo: loadedOrder.orderNo,
          userId: firebaseUser.uid,
          userEmail: firebaseUser.email || '',
          paymentMethod,
          receivingAccountId: selectedAccount.id,
          receivingAccountNumber: selectedAccount.accountNumber,
          senderAccountNumber: senderNumber.trim().slice(0, 64),
          transactionId: normalizedTx.slice(0, 128),
          ...(paymentMethod === 'Bank Transfer' && bankName.trim() ? { bankName: bankName.trim().slice(0, 120) } : {}),
          amountPaid: loadedOrder.finalAmount,
          ...(receiptUrl ? { receiptUrl } : {}),
          status: 'pending',
        },
        true
      );

      await saveEntityDoc('orders', loadedOrder.id, { status: 'pending_verification' }, false);
      await createNotification(
        firebaseUser.uid,
        `Payment Submitted for ${loadedOrder.orderNo}`,
        `Transaction ${normalizedTx} for ৳${loadedOrder.finalAmount} via ${paymentMethod} is awaiting admin verification.`,
        'payment'
      );

      await refreshAllData();
      setLoadedOrder({ ...loadedOrder, status: 'pending_verification' });
      notify('success', 'Payment details submitted! Administrators have been notified for verification.');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Payment submission failed.';
      notify('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <StudentShell title={`Order ${orderNo}`} breadcrumb="Monetization / Manual Payment">
      {loading ? (
        <div className="p-8 text-sm text-slate-500"><L>Loading order summary…</L></div>
      ) : !loadedOrder ? (
        <EmptyState
          title="Order Not Found"
          description="We could not locate this order under your account."
          actionLabel="View Plans"
          onAction={() => navigate('/plans')}
        />
      ) : (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Left: Order Summary & Payment Accounts */}
          <div className="lg:col-span-5 space-y-5">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono text-slate-500"><L>Order Reference</L></span>
                <span className="text-xs font-mono font-bold text-sky-700 dark:text-sky-400">
                  {loadedOrder.orderNo}
                </span>
              </div>
              <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                {loadedOrder.planName}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Scope: {loadedOrder.accessScope === 'full' ? 'Full Platform' : `Class (${loadedOrder.classId})`} · Duration: {loadedOrder.durationMonths} Month(s)
              </p>

              {loadedOrder.status === 'pending_payment' && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <label htmlFor="order-voucher-code" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Discount Voucher Code
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="order-voucher-code"
                      type="text"
                      value={orderVoucherCode}
                      onChange={(event) => setOrderVoucherCode(event.target.value.toUpperCase())}
                      placeholder="Enter voucher code"
                      autoComplete="off"
                      className="min-h-[42px] flex-1 min-w-0 px-3 py-2 text-sm font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      onClick={() => void handleApplyOrderVoucher()}
                      disabled={applyingVoucher || !orderVoucherCode.trim()}
                      className="min-h-[42px] px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap"
                    >
                      {applyingVoucher ? 'Applying…' : 'Apply Voucher'}
                    </button>
                  </div>
                  {loadedOrder.voucherCode && (
                    <p className="text-xs text-emerald-700 dark:text-emerald-400">
                      Applied: {loadedOrder.voucherCode}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-500">
                    Apply a valid discount voucher before submitting your payment.
                  </p>
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400"><L>Original Price</L></span>
                  <span className="font-mono tabular-nums">৳{loadedOrder.originalPrice}</span>
                </div>
                {loadedOrder.discountAmount > 0 && (
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                    <span>Voucher Discount ({loadedOrder.voucherCode})</span>
                    <span className="font-mono tabular-nums">-৳{loadedOrder.discountAmount}</span>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-slate-800 font-bold text-base">
                  <span><L>Final Payable Amount</L></span>
                  <span className="font-mono tabular-nums text-sky-700 dark:text-sky-400">
                    ৳{loadedOrder.finalAmount}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
                <span className="text-slate-500"><L>Current Order Status:</L></span>
                <span className="font-mono font-semibold uppercase text-slate-900 dark:text-slate-100">
                  {loadedOrder.status.replace('_', ' ')}
                </span>
              </div>
            </div>

            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <h3 className="text-sm font-bold font-display text-slate-900 dark:text-slate-100">
                Active Receiving Payment Accounts
              </h3>
              <div className="space-y-3">
                {activeAccounts.map((acc) => {
                  const isSel = selectedAccount?.id === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => setSelectedAccountId(acc.id)}
                      className={`w-full text-left p-4 rounded-xl border transition-colors ${
                        isSel
                          ? 'border-sky-600 bg-sky-50/60 dark:bg-sky-950/40'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'
                      }`}
                    >
                      <p className="text-xs font-semibold text-sky-700 dark:text-sky-400">
                        {acc.supportedMethods.join(' · ')}
                      </p>
                      <p className="text-sm font-bold font-mono text-slate-900 dark:text-slate-100 mt-1">
                        {acc.accountNumber}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                        {acc.holderName} ({acc.accountType})
                      </p>
                      {acc.bankName && (
                        <p className="text-[11px] font-mono text-slate-500 mt-1">
                          {acc.bankName} · {acc.branchName} · Routing {acc.routingNumber}
                        </p>
                      )}
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                        {acc.instructions}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right: Payment Submission Form or Verification State */}
          <div className="lg:col-span-7 space-y-5">
            {loadedOrder.status === 'paid' ? (
              <div className="bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800 rounded-xl p-8 text-center">
                <CheckCircle2 className="w-10 h-10 text-emerald-600 mx-auto mb-3" />
                <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
                  Payment Approved & Subscription Active
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-2">
                  Your payment has been verified and your subscription is live.
                </p>
                <button
                  type="button"
                  onClick={() => navigate('/subscriptions')}
                  className="mt-5 px-5 py-2.5 rounded-lg bg-sky-700 text-white text-sm font-semibold"
                >
                  View Active Subscriptions
                </button>
              </div>
            ) : loadedOrder.status === 'pending_verification' ? (
              <div className="bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800 rounded-xl p-8">
                <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-semibold text-sm mb-2">
                  <Receipt className="w-5 h-5" />
                  <span><L>Pending Administrative Verification</L></span>
                </div>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  We have received your manual payment details for ৳{loadedOrder.finalAmount}. Once an authorized administrator verifies your transaction ID, your subscription will activate automatically and you will be notified.
                </p>
              </div>
            ) : (
              <form
                onSubmit={handlePaymentSubmit}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8 space-y-5"
              >
                <div>
                  <h2 className="text-lg font-bold font-display text-slate-900 dark:text-slate-100">
                    Submit Manual Payment Proof
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Transfer the exact locked amount to your chosen account on the left, then submit your Transaction ID below.
                  </p>
                </div>

                {loadedOrder.status === 'rejected' && relatedPayments[0]?.rejectionReason && (
                  <div className="p-4 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
                    <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold"><L>Previous submission rejected</L></p>
                      <p className="mt-0.5">{relatedPayments[0].rejectionReason}. You may retry below.</p>
                    </div>
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="pay-method" className="block text-xs font-medium mb-1.5">
                      Payment Method
                    </label>
                    <select
                      id="pay-method"
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                      className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {(selectedAccount?.supportedMethods || ['bKash', 'Nagad', 'Rocket', 'Upay', 'Bank Transfer']).map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium mb-1.5">
                      Verified Amount Paid (Locked by Server)
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={`৳${loadedOrder.finalAmount}`}
                      className="w-full px-3 py-2.5 text-sm font-mono font-bold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950/60 text-slate-700 dark:text-slate-300"
                    />
                  </div>
                </div>

                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="pay-sender" className="block text-xs font-medium mb-1.5">
                      Sender Mobile / Account Number
                    </label>
                    <input
                      id="pay-sender"
                      type="text"
                      required
                      placeholder="e.g. 017XX-XXXXXX"
                      value={senderNumber}
                      onChange={(e) => setSenderNumber(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>

                  <div>
                    <label htmlFor="pay-txid" className="block text-xs font-medium mb-1.5">
                      Transaction ID (TrxID / Reference)
                    </label>
                    <input
                      id="pay-txid"
                      type="text"
                      required
                      placeholder="e.g. 8N6A9X2M4P"
                      value={txId}
                      onChange={(e) => setTxId(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>

                {paymentMethod === 'Bank Transfer' && (
                  <div>
                    <label htmlFor="pay-bank" className="block text-xs font-medium mb-1.5">
                      Sending Bank Name & Branch
                    </label>
                    <input
                      id="pay-bank"
                      type="text"
                      required
                      placeholder="e.g. City Bank PLC, Gulshan Branch"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                )}

                <div>
                  <label htmlFor="pay-receipt" className="block text-xs font-medium mb-1.5">
                    Optional Payment Screenshot / Bank Slip (Max 4MB)
                  </label>
                  <label className="flex items-center gap-2.5 px-4 py-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-950 text-xs text-slate-600 dark:text-slate-400">
                    <Upload className="w-4 h-4 text-sky-700 dark:text-sky-400" />
                    <span>{receiptFile ? receiptFile.name : 'Choose receipt image (PNG, JPG, PDF)'}</span>
                    <input
                      id="pay-receipt"
                      type="file"
                      accept="image/*,.pdf"
                      className="sr-only"
                      onChange={(e) => setReceiptFile(e.target.files?.[0] || null)}
                    />
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 px-4 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
                >
                  {submitting ? 'Submitting Payment…' : 'Submit Payment for Verification'}
                </button>
              </form>
            )}

            {relatedPayments.length > 0 && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
                <h3 className="text-sm font-bold font-display mb-3"><L>Submission History for this Order</L></h3>
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {relatedPayments.map((p: PaymentRecord) => (
                    <div key={p.id} className="py-2.5 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {p.paymentMethod} · TrxID: {p.transactionId}
                        </p>
                        <p className="text-slate-500">Sender: {p.senderAccountNumber} · ৳{p.amountPaid}</p>
                      </div>
                      <span className="font-mono uppercase font-semibold">{p.status}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </StudentShell>
  );
}

export function RedeemVoucherPage() {
  const { firebaseUser, refreshAllData, navigate, notify } = usePlatform();
  const [code, setCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);

  const handleRedeem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) {
      notify('info', 'Please sign in with Google to redeem an Access Voucher.');
      navigate('/login');
      return;
    }
    const clean = code.trim().toUpperCase();
    if (!clean) return;

    setRedeeming(true);
    try {
      const found = await fetchCollection<VoucherRecord>('vouchers', [['code', '==', clean]], 1);
      const voucher = found[0];
      if (!voucher) {
        notify('error', `Voucher code "${clean}" was not found.`);
        return;
      }

      const myRedemptions = await fetchCollection<VoucherRedemption>('voucher_redemptions', [
        ['userId', '==', firebaseUser.uid],
      ]);
      const countForVoucher = myRedemptions.filter((r) => r.voucherId === voucher.id).length;

      const check = validateAccessVoucher(voucher, countForVoucher, firebaseUser.email || '');
      if (!check.valid) {
        notify('error', check.error || 'Voucher cannot be redeemed.');
        return;
      }

      // Server-side atomic reservation prevents concurrent over-redemption / race conditions
      await reserveVoucherServerSide(voucher);

      const startIso = new Date().toISOString();
      const expiryIso = calculateSubscriptionExpiry(startIso, voucher.durationMonths || 1);

      await redeemAccessVoucherAtomic({
        voucher,
        userId: firebaseUser.uid,
        userEmail: firebaseUser.email || '',
        startDate: startIso,
        expiryDate: expiryIso,
      });

      await refreshAllData();
      setCode('');
      notify('success', `Access Voucher ${clean} redeemed! Your subscription is now active.`);
      navigate('/subscriptions');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Voucher redemption failed.';
      notify('error', msg);
    } finally {
      setRedeeming(false);
    }
  };

  return (
    <StudentShell title="Redeem Access Voucher" breadcrumb="Monetization / Vouchers">
      <div className="max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 sm:p-8">
        <div className="flex items-center gap-2 text-sky-700 dark:text-sky-400 text-sm font-semibold mb-2">
          <Ticket className="w-4 h-4" />
          <span><L>Instant Subscription Activation</L></span>
        </div>
        <h2 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
          Enter Your Access Voucher Code
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
          Access Vouchers grant direct class-specific or full-platform access without manual payment verification. Discount vouchers should be entered on the Subscription Plans page.
        </p>

        <form onSubmit={handleRedeem} className="mt-6 space-y-4">
          <div>
            <label htmlFor="access-voucher-code" className="block text-xs font-medium mb-1.5">
              Voucher Code
            </label>
            <input
              id="access-voucher-code"
              type="text"
              required
              placeholder="e.g. SCHOLARFREE2026"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              className="w-full px-4 py-3 text-base font-mono uppercase rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <button
            type="submit"
            disabled={redeeming}
            className="w-full py-2.5 px-4 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-50 text-white text-sm font-semibold"
          >
            {redeeming ? 'Verifying & Activating…' : 'Redeem Access Voucher'}
          </button>
        </form>
      </div>
    </StudentShell>
  );
}

export function SubscriptionsPage() {
  const { subscriptions, orders, classes, navigate } = usePlatform();

  return (
    <StudentShell
      title="Subscriptions & Payment History"
      breadcrumb="Monetization / My Subscriptions"
      actions={
        <button
          type="button"
          onClick={() => navigate('/plans')}
          className="px-4 py-2 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold whitespace-nowrap"
        >
          Upgrade / Renew
        </button>
      }
    >
      <div className="space-y-8">
        <section className="space-y-4">
          <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
            Active & Past Subscriptions
          </h2>
          {subscriptions.length === 0 ? (
            <EmptyState
              title="No Paid Subscriptions Yet"
              description="Purchase a class-specific or full-platform plan, or redeem an Access Voucher."
              actionLabel="Browse Plans"
              onAction={() => navigate('/plans')}
            />
          ) : (
            <div className="grid sm:grid-cols-2 gap-4">
              {subscriptions.map((sub) => {
                const active = isSubscriptionActive(sub);
                const daysLeft = Math.max(
                  0,
                  Math.ceil((Date.parse(sub.expiryDate) - Date.now()) / (1000 * 60 * 60 * 24))
                );
                const clsName = sub.classId
                  ? classes.find((c) => c.id === sub.classId)?.name || sub.classId
                  : 'All Paid Classes (Full Platform)';

                return (
                  <div
                    key={sub.id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-2"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono text-slate-500">{clsName}</span>
                      <span
                        className={`font-mono font-semibold uppercase ${
                          active ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'
                        }`}
                      >
                        {active ? `Active · ${daysLeft}d left` : sub.status}
                      </span>
                    </div>
                    <h3 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
                      {sub.planName}
                    </h3>
                    <p className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      Start: {new Date(sub.startDate).toLocaleDateString()} · Expiry:{' '}
                      {new Date(sub.expiryDate).toLocaleDateString()}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="space-y-4">
          <h2 className="text-base font-bold font-display text-slate-900 dark:text-slate-100">
            Order & Payment History
          </h2>
          {orders.length === 0 ? (
            <div className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-6 text-sm text-slate-500">
              No orders placed yet.
            </div>
          ) : (
            <>
              {/* Mobile Order Cards */}
              <div className="md:hidden space-y-3">
                {orders.map((ord) => (
                  <div
                    key={ord.id}
                    className="bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl p-4 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                        {ord.orderNo}
                      </span>
                      <StatusIndicator
                        tone={
                          ord.status === 'paid'
                            ? 'success'
                            : ord.status === 'rejected'
                            ? 'danger'
                            : ord.status === 'cancelled'
                            ? 'neutral'
                            : 'warning'
                        }
                        label={ord.status.replace('_', ' ')}
                      />
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-700 dark:text-slate-300 truncate pr-2">{ord.planName}</span>
                      <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100 shrink-0">
                        ৳{ord.finalAmount}
                      </span>
                    </div>
                    <Button
                      fullWidth
                      size="sm"
                      variant={ord.status === 'pending_payment' || ord.status === 'rejected' ? 'primary' : 'secondary'}
                      onClick={() => navigate(`/order/${ord.orderNo}`)}
                    >
                      {ord.status === 'pending_payment' || ord.status === 'rejected' ? 'Pay Now' : 'View Details'}
                    </Button>
                  </div>
                ))}
              </div>

              {/* Desktop Order Table */}
              <div className="hidden md:block bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-xl overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-[var(--border-hairline)] text-xs text-slate-500 bg-slate-50/60 dark:bg-slate-950/40">
                    <tr>
                      <th className="py-3 px-4 font-semibold"><L>Order No</L></th>
                      <th className="py-3 px-4 font-semibold"><L>Plan</L></th>
                      <th className="py-3 px-4 font-semibold text-right"><L>Amount</L></th>
                      <th className="py-3 px-4 font-semibold"><L>Status</L></th>
                      <th className="py-3 px-4 font-semibold text-right"><L>Action</L></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-hairline)]">
                    {orders.map((ord) => (
                      <tr key={ord.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-mono text-xs font-semibold">{ord.orderNo}</td>
                        <td className="py-3 px-4 text-xs">{ord.planName}</td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums">৳{ord.finalAmount}</td>
                        <td className="py-3 px-4">
                          <StatusIndicator
                            tone={
                              ord.status === 'paid'
                                ? 'success'
                                : ord.status === 'rejected'
                                ? 'danger'
                                : ord.status === 'cancelled'
                                ? 'neutral'
                                : 'warning'
                            }
                            label={ord.status.replace('_', ' ')}
                          />
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => navigate(`/order/${ord.orderNo}`)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-sky-700 dark:text-sky-400 hover:underline cursor-pointer"
                          >
                            {ord.status === 'pending_payment' || ord.status === 'rejected' ? (
                              <>
                                <CreditCard className="w-3.5 h-3.5" />
                                <span><L>Pay Now</L></span>
                              </>
                            ) : (
                              <>
                                <FileText className="w-3.5 h-3.5" />
                                <span><L>Details</L></span>
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </StudentShell>
  );
}

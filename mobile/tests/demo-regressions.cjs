const assert = require('node:assert/strict');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const Module = require('node:module');
const { beforeEach, test } = require('node:test');
const ts = require('typescript');

const ActualDate = Date;
const testTime = new Date(2026, 11, 9, 7).getTime();
let now = testTime;
global.Date = class TestDate extends ActualDate {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
};

// These store tests run without the native runtime or a device.
const load = Module._load;
const deviceStorage = new Map();
const secureStorage = new Map();
const storageMock = (data) => ({
  getItem: async (key) => data.get(key) ?? null,
  setItem: async (key, value) => { data.set(key, value); },
  removeItem: async (key) => { data.delete(key); },
});
Module._load = function (name, ...args) {
  if (name === 'expo') return { uuid: { v4: randomUUID } };
  if (name === 'expo-location') return {};
  if (name === '@react-native-async-storage/async-storage') {
    return storageMock(deviceStorage);
  }
  if (name === 'expo-secure-store') {
    const storage = storageMock(secureStorage);
    return { getItemAsync: storage.getItem, setItemAsync: storage.setItem, deleteItemAsync: storage.removeItem };
  }
  return load.call(this, name, ...args);
};
require.extensions['.ts'] = (module, filename) => {
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, filename);
};

const { useMockAppStore } = require('../src/store/mockAppStore.ts');
const { DEMO_ACCOUNT_PASSWORD, readDemoDirectory, readRememberedDemoSession, saveRememberedDemoSession } = require('../src/store/demoAuthStorage.ts');
const { demoProviderIdentities } = require('../src/store/demoIdentityProviders.ts');
const { useBonusSettingsStore } = require('../src/features/salon/bonusSettingsStore.ts');
const { isPublishedBranch } = require('../src/features/salon/onboarding.ts');
const { summarizeBranchPeriod, summarizeMonthlyFinances } = require('../src/features/salon/branchReports.ts');
const { getStaffAdvances, getStaffPayBalances, payWorkdayKey, summarizeStaffWorkdays } = require('../src/features/salon/payroll.ts');
const { summarizePettyCash } = require('../src/features/salon/pettyCash.ts');
const { customerBarbersForServices, isAssignedBranchBarber } = require('../src/features/salon/staffScheduling.ts');
const { getLocalTodayIso } = require('../src/utils/bookingSlots.ts');
const { branchOpenNow, canRequestOnlineBooking } = require('../src/utils/branchHours.ts');
const { formatBookingDate, getBookingIsoDate, shiftIsoDate } = require('../src/utils/reportDates.ts');

const state = useMockAppStore.getState;
const setState = useMockAppStore.setState;
const initial = state();
const today = getLocalTodayIso();
const yesterday = shiftIsoDate(today, -1);
const tomorrow = shiftIsoDate(today, 1);
const branchId = 'br-1';
const branchKey = (date) => branchId + ':' + date;
const branch = () => state().branches.find((item) => item.id === branchId);
const member = (id = 'st-1') => state().staff.find((item) => item.id === id);
const booking = (id, fields) => ({
  ...initial.bookings[0], id, branchId, barberId: 'st-1', isoDate: today, dateKey: 'TODAY',
  serviceIds: ['srv-1'], serviceNames: [initial.masterServices[0].name],
  amount: 1000, duration: 30, timeSlot: '10:00 AM', status: 'APPROVED', paymentMethod: null, ...fields,
});
const selectUser = (id) => setState({ currentUser: state().registeredUsers.find((user) => user.id === id) });
const addExpense = (date = today) => state().addDailyExpense({ branchId, date, category: 'TEA', amount: 100, note: '' });

beforeEach(async () => {
  now = testTime;
  await saveRememberedDemoSession(null);
  deviceStorage.clear();
  secureStorage.clear();
  useBonusSettingsStore.setState({ tiersByOwner: {} });
  setState(initial);
  state().quickDemoLogin('owner');
  setState({ bookings: [], barberPayouts: [], dailyExpenses: [], openingPettyCash: {}, closingPettyCashAdjustments: {} });
});

test('customer barber selection requires a current barber who covers the full service combination', () => {
  const barbers = [
    { id:'first',userId:'first-user',assignedServiceIds:['haircut'],liveStatus:'OFF_SHIFT' },
    { id:'second',userId:'second-user',assignedServiceIds:['beard'],liveStatus:'SERVING' },
    { id:'elsewhere',assignedServiceIds:['haircut','beard'],liveStatus:'UNAVAILABLE' },
    { id:'ended',assignedServiceIds:['haircut','beard'],liveStatus:'OFF_SHIFT',acceptsAppointments:false },
  ];
  assert.deepEqual(customerBarbersForServices(barbers,'missing',['haircut']),[]);
  assert.deepEqual(customerBarbersForServices(barbers,'elsewhere',['haircut']),[]);
  assert.deepEqual(customerBarbersForServices(barbers,'ended',['haircut']),[]);
  assert.deepEqual(customerBarbersForServices(barbers,'ANY',['haircut','beard']),[]);
  assert.deepEqual(customerBarbersForServices(barbers,'first-user',['haircut']),[barbers[0]]);
  assert.deepEqual(customerBarbersForServices(barbers,'ANY',['beard']),[barbers[1]]);
});

test('online booking follows the branch date and hours and respects a closed cashier', () => {
  const scheduled = { ...branch(), timeZone:'Asia/Colombo', workingHours:[
    { dayOfWeek:5, openMinute:9*60, closeMinute:21*60, isClosed:false },
  ] };
  const fridayInColombo = new Date('2026-12-11T04:00:00Z');
  assert.equal(branchOpenNow(scheduled, fridayInColombo),true);
  assert.equal(canRequestOnlineBooking(scheduled, fridayInColombo),true);
  assert.equal(canRequestOnlineBooking({ ...scheduled, cashierClosed:true }, fridayInColombo),false);
  assert.equal(canRequestOnlineBooking(scheduled, new Date('2026-12-11T16:00:00Z')),false);
  assert.equal(canRequestOnlineBooking({ ...scheduled, manualStatusDate:'2026-12-11', manualStatus:false }, fridayInColombo),false);
});

test('a barber service enables their branch menu, and a manager works as a barber at one assigned branch', () => {
  const serviceId = 'srv-2';
  setState({ staff: state().staff.map((item) => item.id === 'st-1' ? { ...item, assignedServiceIds: [] } : item) });
  assert.equal(state().toggleBranchService(branchId, serviceId), true);
  assert.ok(!branch().assignedServiceIds.includes(serviceId));
  assert.equal(state().setStaffServices('st-1', [serviceId]), true);
  assert.ok(branch().assignedServiceIds.includes(serviceId));

  const manager = state().staff.find((item) => item.role === 'MANAGER');
  assert.equal(state().assignManagerBranches(manager.id, [branchId, 'br-2'], branchId, false), true);
  assert.equal(state().toggleBranchBarber('br-2', manager.id), true);
  assert.equal(member(manager.id).role, 'MANAGER');
  assert.equal(isAssignedBranchBarber(member(manager.id), branchId), false);
  assert.equal(isAssignedBranchBarber(member(manager.id), 'br-2'), true);
  assert.deepEqual(new Set(member(manager.id).managedBranchIds), new Set([branchId, 'br-2']));
  assert.equal(state().toggleBranchBarber('br-2', manager.id), true);
  assert.equal(isAssignedBranchBarber(member(manager.id), 'br-2'), false);
});

test('Start Next protects appointments and prioritizes the barber’s own waiting customer', () => {
  now = new ActualDate(2026,11,9,12).getTime();
  const barber = member();
  setState({ staff: [...state().staff, ...['next-2','next-3'].map((id) => ({ ...barber, id }))] });
  const general = ['general-1','general-2','general-3'].map((id,index) => booking(id, {
    customerName:id, barberId:'ANY', isWalkIn:true, joinedAt:now-5000+index,
  }));
  const personal = booking('personal', { customerName:'Personal customer', barberId:'next-3', isWalkIn:true, joinedAt:now-1000 });
  setState({ bookings: [
    ...general,personal,booking('at-one-1',{ barberId:barber.id,timeSlot:'1:00 PM' }),
    booking('at-one-2',{ barberId:'next-2',timeSlot:'1:00 PM' }),booking('at-twelve-five',{ barberId:'next-3',timeSlot:'12:05 PM' }),
  ] });
  assert.equal(state().seatNextWalkIn(barber.id),'general-1');
  assert.equal(state().seatNextWalkIn('next-2'),'general-2');
  assert.equal(state().seatNextWalkIn('next-3'),'');
  assert.equal(state().seatBooking('personal'),'');
  state().toggleBookingNoShowFlag('at-twelve-five');
  assert.equal(state().confirmBookingNoShow('at-twelve-five'),false);
  now += 5 * 60_000;
  assert.equal(state().confirmBookingNoShow('at-twelve-five'),true);
  assert.equal(state().seatNextWalkIn('next-3'),'Personal customer');
  assert.equal(state().bookings.find(({ id }) => id === 'general-3').barberId,'ANY');
});

test('booking ownership and favourites follow the account after a rename and account switch', () => {
  state().quickDemoLogin('customer');
  state().updateCurrentUser({ name: 'Same customer name' });
  state().openFullScreenSalonBooking(branchId, 'st-1');
  state().toggleBookingService('srv-1');
  state().setBookingTimeSlot('10:00 AM');
  assert.ok(state().confirmCustomerAppointment());
  const result = state().bookings[0];
  assert.equal(result.customerId, 'usr-cust-1');
  state().updateCurrentUser({ name: 'Renamed customer' });
  assert.equal(state().openRescheduleBookingFlow(result.id), true);
  assert.equal(state().toggleSalonFav('br-2'), true);
  assert.equal(state().toggleBarberFav('st-3'), true);

  selectUser('usr-cust-2');
  state().updateCurrentUser({ name: 'Same customer name' });
  assert.equal(state().openRescheduleBookingFlow(result.id), false);
  assert.equal(state().confirmCustomerAppointment(), null);
  assert.equal(state().cancelBooking(result.id), false);
  assert.equal(state().currentUser.favoriteBranchIds?.includes('br-2') ?? false, false);
  assert.equal(state().currentUser.favoriteStaffIds?.includes('st-3') ?? false, false);
  selectUser('usr-cust-1');
  assert.ok(state().currentUser.favoriteBranchIds.includes('br-2'));
  assert.ok(state().currentUser.favoriteStaffIds.includes('st-3'));
  assert.equal(state().cancelBooking(result.id), true);
  assert.equal(state().bookings[0].status, 'CANCELLED');
});

test('tight-gap approvals never shift a booking into another booking or past closing time', () => {
  setState({ bookings: [
    booking('request', { status: 'PENDING' }),
    booking('next', { timeSlot: '10:20 AM' }),
    booking('later', { timeSlot: '10:50 AM' }),
  ] });
  assert.equal(state().approveBookingRequest('request', 'st-1').ok, false);
  assert.deepEqual(state().bookings.map((item) => item.timeSlot), ['10:00 AM', '10:20 AM', '10:50 AM']);

  setState({ bookings: [booking('request', { status: 'PENDING' }), booking('next', { timeSlot: '10:20 AM' })] });
  assert.equal(state().approveBookingRequest('request', 'st-1').ok, true);
  assert.equal(state().bookings[1].timeSlot, '10:35 AM');

  const { checkBarberIntervalFit } = require('../src/utils/bookingSlots.ts');
  const result = checkBarberIntervalFit({
    startMinutes: 600, durationMinutes: 30, barberId: 'st-1', branchId, todayIso: today,
    bookings: [booking('next', { timeSlot: '10:20 AM' })], windows: [{ start: 540, end: 660 }],
  });
  assert.equal(result.state, 'CONFLICT');
});

test('reassigning an appointment accepts both clock formats and still checks for conflicts', () => {
  const old = initial.bookings.find((item) => item.id === 'bk-102');
  assert.equal(old.timeSlot, '4:30 PM');
  setState({ bookings: [old, booking('conflict', { timeSlot: '04:30 PM', barberId: 'st-2' })] });
  const edit = { customerName: old.customerName, barberId: 'st-2', timeSlot: old.timeSlot };
  assert.equal(state().updateQueueBooking(old.id, edit), false);
  setState({ bookings: [old] });
  assert.equal(state().updateQueueBooking(old.id, edit), true);
  assert.equal(state().bookings[0].barberId, 'st-2');
  assert.equal(state().updateQueueBooking(old.id, { ...edit, timeSlot: '16:30 PM' }), false);
  assert.equal(state().updateQueueBooking(old.id, { ...edit, timeSlot: '11:30 PM' }), false);
});

test('a previous-day chair record preserves history without occupying today’s chair', () => {
  setState({ bookings: [booking('old', { isoDate: yesterday, status: 'IN_CHAIR' })] });
  assert.equal(state().removeStaffMember('st-1'), 'activeBookings');
  setState({ bookings: [
    booking('old', { isoDate: yesterday, status: 'IN_CHAIR' }),
    booking('first'),
    booking('second'),
  ] });
  assert.ok(state().seatBooking('first'));
  assert.equal(state().seatBooking('second'), '');
  assert.equal(state().bookings.find((item) => item.id === 'old').status, 'IN_CHAIR');
  assert.equal(state().cancelExpiredBookings(branchId, yesterday), 1);
});

test('approved appointments use the same exact cutoff for cancellation and rescheduling', () => {
  state().quickDemoLogin('customer');
  const ownBooking = { customerId: 'usr-cust-1', timeSlot: '10:00 AM' };
  setState({ bookings: [booking('approved', ownBooking), booking('expired', { ...ownBooking, isoDate: yesterday }),
    booking('pending', { ...ownBooking, status: 'PENDING' })] });
  now = new Date(2026, 11, 9, 9, 45).getTime();
  assert.equal(state().openRescheduleBookingFlow('approved'), true);
  state().setBookingTimeSlot('11:00 AM');
  now += 1000;
  assert.equal(state().confirmCustomerAppointment(), null);
  assert.equal(state().cancelBooking('approved'), false);
  assert.equal(state().openRescheduleBookingFlow('approved'), false);
  assert.equal(state().cancelBooking('expired'), false);
  assert.equal(state().cancelBooking('pending'), true);
});

test('legacy date labels and sample bookings use the demo session date', () => {
  const legacy = booking('legacy-date', { isoDate: undefined, dateKey: 'YESTERDAY' });
  assert.equal(getBookingIsoDate(legacy), yesterday);
  assert.equal(formatBookingDate(legacy, (key) => key), 'ui.owner.date.yesterday');
  const expired = initial.bookings.filter((item) => getBookingIsoDate(item) < today);
  assert.ok(expired.length > 0);
  assert.ok(expired.every((item) => ['COMPLETED', 'NO_SHOW'].includes(item.status)));
  now += 86400000;
  assert.equal(getBookingIsoDate(legacy), yesterday);
});

test('queue cancellation keeps historical rows and branch archival preserves finance data', () => {
  const sale = booking('sale', { status: 'COMPLETED', paymentMethod: 'CASH' });
  const queue = booking('queue', { isWalkIn: true, barberId: 'ANY', joinedAt: now, timeSlot: 'Walk-in' });
  setState({ bookings: [sale, queue] });
  assert.equal(addExpense(), true);
  assert.equal(state().recordStaffAdvance('st-1', 50), true);
  assert.equal(state().removeBranch(branchId), 'activeBookings');
  assert.equal(state().removeQueueBooking(queue.id), true);
  assert.equal(state().bookings.find((item) => item.id === queue.id).status, 'CANCELLED');
  assert.equal(state().removeBranch(branchId), 'archived');
  assert.equal(isPublishedBranch(branch()), false);
  assert.equal(member().assignedBranchId, null);
  assert.equal(addExpense(), false);

  const totals = summarizeMonthlyFinances({
    branchIds: [branchId], startIso: today, endIso: today, bookings: state().bookings,
    expenses: state().dailyExpenses, payouts: state().barberPayouts,
  });
  assert.deepEqual(totals.totals, { income: 1000, payments: 0, expenses: 100, advances: 50 });
});

test('service changes are scoped to the owner and active bookings prevent removing a service', () => {
  assert.equal(state().addMasterService({ name: 'Audit service', categoryId: 'cat-standard', price: 400, duration: 20 }), true);
  const service = state().masterServices[0];
  assert.equal(service.ownerId, state().currentUser.id);
  state().toggleBranchService(branchId, service.id);
  const currentOwner = state().currentUser;
  setState({ currentUser: { ...currentOwner, id: 'other-owner' } });
  assert.equal(state().removeMasterService(service.id), false);
  assert.ok(branch().assignedServiceIds.includes(service.id));

  setState({ currentUser: currentOwner, bookings: [booking('service-booking', { serviceIds: [service.id] })] });
  assert.equal(state().toggleBranchService(branchId, service.id), false);
  assert.equal(state().removeMasterService(service.id), false);
  setState({ bookings: [booking('service-booking', { serviceIds: [service.id], status: 'COMPLETED' })] });
  assert.equal(state().removeMasterService(service.id), true);
  assert.equal(state().masterServices[0].archived, true);
  assert.deepEqual(state().bookings[0].serviceIds, [service.id]);
});

test('renaming a service retains booked time, price and service identity when rescheduling', () => {
  const service = state().masterServices[0];
  const booked = booking('legacy', { serviceIds: undefined, customerId: 'usr-cust-1' });
  setState({ bookings: [booked] });
  assert.equal(state().updateMasterService(service.id, { ...service, name: 'Renamed service', price: 2100, duration: 60 }), true);
  state().quickDemoLogin('customer');
  assert.equal(state().openRescheduleBookingFlow(booked.id), true);
  state().setBookingTimeSlot('11:00 AM');
  assert.ok(state().confirmCustomerAppointment());
  assert.deepEqual(state().bookings[0].serviceIds, ['srv-1']);
  assert.deepEqual(state().bookings[0].serviceNames, booked.serviceNames);
  assert.equal(state().bookings[0].amount, booked.amount);
  assert.equal(state().bookings[0].duration, booked.duration);
});

test('branch creation selects the intended salon when an owner manages several salons', () => {
  const otherSalon = { ...branch(), id: 'second-salon', businessId: 'second-business', groupName: 'Other Salon' };
  setState({ branches: [...state().branches, otherSalon], ownerDeskBranchId: branchId });
  const draft = { name: 'Second Salon Location', area: 'Galle', lat: 6.05, lng: 80.22, description: '', audience: 'UNISEX' };
  assert.equal(state().createBranch(draft), false);
  assert.equal(state().createBranch({ ...draft, salonBranchId: otherSalon.id }), true);
  assert.equal(state().branches.at(-1).businessId, otherSalon.businessId);
});

test('completing a booking with just an amount adds it to cash income', () => {
  setState({ bookings: [
    booking('ready', { status: 'IN_CHAIR', amount: 1250.5 }),
    booking('card-sale', { status: 'COMPLETED', paymentMethod: 'CARD', amount: 500 }),
  ] });
  assert.equal(state().completeBookingWork({ bookingId: 'ready', amount: 1250.5 }), true);
  assert.equal(state().bookings[0].status, 'COMPLETED');
  assert.equal(state().bookings[0].paymentMethod, 'CASH');
  const cash = summarizePettyCash(branchId, today, state().bookings, [], {}, {}, []);
  assert.equal(cash.cashIncome, 1250.5);
  const report = summarizeMonthlyFinances({
    branchIds: [branchId], startIso: today, endIso: today, bookings: state().bookings, expenses: [], payouts: [],
  });
  assert.equal(report.totals.income, 1750.5);
});

test('editing the final price records a reason and only managers and owners can waive a charge', () => {
  const work = booking('adjusted', { status: 'IN_CHAIR' });
  setState({ bookings: [work] });
  state().quickDemoLogin('barber');
  assert.equal(state().completeBookingWork({ bookingId: work.id, amount: 900 }), false);
  assert.equal(state().completeBookingWork({ bookingId: work.id, amount: 0, adjustmentReason: 'Waived' }), false);
  assert.equal(state().completeBookingWork({ bookingId: work.id, amount: 900, adjustmentReason: ' Offer ' }), true);
  assert.equal(state().bookings[0].priceAdjustment.reason, 'Offer');
  assert.equal(state().bookings[0].priceAdjustment.originalAmount, work.amount);

  setState({ bookings: [work] });
  state().quickDemoLogin('manager');
  assert.equal(state().completeBookingWork({ bookingId: work.id, amount: 0, adjustmentReason: 'Waived' }), true);
  assert.equal(state().bookings[0].priceAdjustment.changedBy.id, state().currentUser.id);
});

test('customer signup verifies the contacts and supports password sign-in by phone or email', async () => {
  const phone = '0777712345';
  const email = 'customer@example.test';
  const password = 'Customer-demo-test-password';
  const accountCount = state().registeredUsers.length;
  state().signOutToAuth();
  const signIn = (identifier, input = password) => state().signInWithPassword({ identifier, password: input, rememberMe: false });
  assert.deepEqual(await signIn(phone), { ok: false, errorKey: 'ui.auth.accountNotFound' });
  assert.deepEqual(await signIn('@nimal'), { ok: false, errorKey: 'ui.auth.errEnterIdentifier' });
  assert.equal(state().registeredUsers.length, accountCount);

  const draft = { name: 'New test customer', phone, email, accountRole: 'CUSTOMER', password, confirmPassword: password };
  assert.equal((await state().startSignUp(draft)).ok, false);
  const location = { label: 'Colombo', lat: 6.927, lng: 79.861 };
  assert.deepEqual(await state().startSignUp({ ...draft, location, confirmPassword: 'Different-password' }),
    { ok: false, errorKey: 'ui.auth.passwordMismatch' });
  assert.equal((await state().startSignUp({ ...draft, location })).ok, true);
  assert.equal((await state().verifyOtpAndEnter('000000')).ok, false);
  assert.equal((await state().verifyOtpAndEnter('123456')).ok, true);
  assert.equal(state().authStage, 'otp');
  assert.equal(state().pendingAuthDraft.identifier, email);
  assert.equal(state().registeredUsers.length, accountCount);
  assert.equal((await state().verifyOtpAndEnter('123456')).ok, true);
  assert.equal(state().registeredUsers.length, accountCount + 1);
  assert.equal(state().currentUser.locationLabel, location.label);
  const userId = state().currentUser.id;
  assert.equal([...secureStorage.values(), ...deviceStorage.values()].some((value) => value.includes(password)), false);
  state().signOutToAuth();
  assert.deepEqual(await signIn(phone, 'Incorrect-password'), { ok: false, errorKey: 'ui.auth.invalidCredentials' });
  assert.equal((await signIn('+94 77 771 2345')).ok, true);
  assert.equal(state().currentUser.id, userId);
  state().signOutToAuth();
  assert.equal((await signIn(' CUSTOMER@EXAMPLE.TEST ')).ok, true);
  assert.equal(state().currentUser.id, userId);
  assert.equal((await state().startSignUp({ ...draft, location })).ok, false);
});

test('a provisional walk-in creates a password and keeps the booking identity', async () => {
  const phone = '0778812345';
  assert.ok(state().addWalkInBooking({ branchId, barberId: 'st-1', serviceId: 'srv-1', customerName: 'Walk-in Test', customerPhone: phone }));
  const booked = state().bookings[0];
  const provisional = state().registeredUsers.find((item) => item.id === booked.customerId);
  assert.equal(provisional.isRegistered, false);
  state().signOutToAuth();
  const password = 'WalkIn-demo-test-password';
  assert.equal((await state().startSignUp({
    name: 'Walk-in Test', phone: '+94 77 881 2345', password, confirmPassword: password, accountRole: 'CUSTOMER',
    location: { label: 'Colombo', lat: 6.927, lng: 79.861 },
  })).ok, true);
  assert.equal((await state().verifyOtpAndEnter('123456')).ok, true);
  assert.equal(state().currentUser.id, provisional.id);
  assert.equal(state().currentUser.isRegistered, true);
});

test('an email-only customer can verify a phone later and claim their walk-in history', async () => {
  const phone = '0778812345';
  assert.ok(state().addWalkInBooking({ branchId, barberId: 'st-1', serviceId: 'srv-1', customerName: 'Walk-in', customerPhone: phone }));
  const walkInId = state().bookings[0].customerId;

  state().signOutToAuth();
  const email = 'email-only@example.test';
  const password = 'Email-only-demo-password';
  assert.equal((await state().startSignUp({
    name: 'Email Customer', email, password, confirmPassword: password, accountRole: 'CUSTOMER',
    location: { label: 'Colombo', lat: 6.927, lng: 79.861 },
  })).ok, true);
  assert.equal(state().pendingAuthDraft.identifier, email);
  assert.equal((await state().verifyOtpAndEnter('123456')).ok, true);
  const userId = state().currentUser.id;
  assert.equal(state().currentUser.phone, '');
  assert.notEqual(userId, walkInId);
  assert.equal(state().bookings[0].customerId, walkInId);
  assert.equal(state().requestProfileContactChange('phone', initial.registeredUsers.find((user) => user.id === 'usr-cust-1').phone), 'duplicate');
  assert.equal(state().requestProfileContactChange('phone', phone), 'verify');
  assert.equal(state().verifyProfileContactChange('000000'), 'invalid');
  assert.equal(state().bookings[0].customerId, walkInId);
  assert.equal(state().verifyProfileContactChange('123456'), 'saved');
  assert.equal(state().bookings[0].customerId, userId);
  assert.equal(state().registeredUsers.some((user) => user.id === walkInId), false);
  state().signOutToAuth();
  assert.equal((await state().signInWithPassword({ identifier: email, password, rememberMe: false })).ok, true);
  assert.equal(state().currentUser.id, userId);
});

for (const provider of ['google', 'apple']) {
  test(`${provider} demo customer signs up with one contact and signs in again using the same identity`, async () => {
    const identity = demoProviderIdentities[provider][0];
    const password = 'Provider-customer-password';
    const select = () => state().continueWithDemoProvider(provider, identity.id, true);
    state().signOutToAuth();
    assert.equal((await state().continueWithDemoProvider(provider, 'unknown', false)).ok, false);
    assert.equal((await select()).ok, true);
    assert.equal(state().authStage, 'auth');
    assert.equal(state().pendingDemoProvider.identity.email, identity.email);
    const form = { name: identity.name, email: 'other@example.test', password, confirmPassword: password,
      accountRole: 'CUSTOMER', location: { label: 'Colombo', lat: 6.927, lng: 79.861 } };
    assert.deepEqual(await state().startSignUp({ ...form, password: '' }), { ok: false, errorKey: 'ui.auth.passwordLength' });
    assert.equal((await state().startSignUp(form)).ok, true);
    assert.equal(state().authStage, 'signedIn');
    assert.equal(state().currentUser.email, identity.email);
    assert.equal(state().currentUser.phone, '');
    assert.equal(state().currentUser.demoProviders[provider], identity.id);
    const userId = state().currentUser.id;
    const saved = await readDemoDirectory();
    assert.equal(saved.registeredUsers.find((user) => user.id === userId).demoProviders[provider], identity.id);
    assert.equal((await readRememberedDemoSession()).userId, userId);

    state().signOutToAuth();
    setState({ registeredUsers: saved.registeredUsers });
    assert.equal((await select()).ok, true);
    assert.equal(state().authStage, 'signedIn');
    assert.equal(state().currentUser.id, userId);
    state().signOutToAuth();
    assert.equal((await state().signInWithPassword({ identifier: identity.email, password, rememberMe: false })).ok, true);
    assert.equal(state().currentUser.id, userId);
    const newEmail = 'updated@example.test';
    assert.equal(state().requestProfileContactChange('email', newEmail), 'verify');
    assert.equal(state().verifyProfileContactChange('123456'), 'saved');
    state().signOutToAuth();
    assert.equal((await select()).ok, true);
    assert.equal(state().currentUser.id, userId);
    assert.equal(state().currentUser.email, newEmail);
  });
}

test('a demo provider owner must verify their phone and enter salon locations before onboarding', async () => {
  const identity = demoProviderIdentities.google[1];
  const password = 'Provider-owner-password';
  state().signOutToAuth();
  assert.equal((await state().continueWithDemoProvider('google', identity.id, false)).ok, true);
  const form = { name: identity.name, phone: '0779912345', password, confirmPassword: password, accountRole: 'OWNER' };
  assert.equal((await state().startSignUp({ ...form, phone: '' })).ok, false);
  assert.equal((await state().startSignUp(form)).ok, false);
  const salon = { ...form, salonName: 'Sample salon', salonLocations: [
    { name: 'Colombo', location: { label: 'Colombo', lat: 6.927, lng: 79.861 } },
    { name: 'Kandy', location: { label: 'Kandy', lat: 7.291, lng: 80.635 } },
  ] };
  const existingPhone = initial.registeredUsers.find((user) => user.id === 'usr-cust-1').phone;
  assert.deepEqual(await state().startSignUp({ ...salon, phone: existingPhone }),
    { ok: false, errorKey: 'ui.auth.contactInUse' });
  assert.equal((await state().startSignUp(salon)).ok, true);
  assert.equal(state().authStage, 'otp');
  assert.equal(state().pendingAuthDraft.identifier, form.phone);
  state().cancelSignupVerification();
  assert.equal(state().authStage, 'auth');
  assert.equal(state().pendingDemoProvider.identity.id, identity.id);
  assert.equal((await state().startSignUp(salon)).ok, true);
  assert.equal((await state().verifyOtpAndEnter('123456')).ok, true);
  assert.equal(state().role, 'owner');
  assert.equal(state().currentUser.email, identity.email);
  const branches = state().branches.filter((branch) => branch.ownerId === state().currentUser.id);
  assert.equal(branches.length, 2);
  assert.ok(branches.every((branch) => !isPublishedBranch(branch)));
});

test('a matching demo provider email requires the existing account password before linking', async () => {
  const identity = demoProviderIdentities.google[2];
  const initialCount = state().registeredUsers.length;
  const select = () => state().continueWithDemoProvider('google', identity.id, false);
  state().signOutToAuth();
  assert.equal((await select()).ok, true);
  assert.equal(state().authStage, 'auth');
  assert.equal(state().pendingDemoProvider.linkUserId, 'usr-cust-1');
  assert.equal((await state().linkDemoProvider('Incorrect password')).ok, false);
  assert.equal(state().authStage, 'auth');
  assert.equal((await state().linkDemoProvider(DEMO_ACCOUNT_PASSWORD)).ok, true);
  assert.equal(state().currentUser.id, 'usr-cust-1');
  assert.equal(state().registeredUsers.length, initialCount);
  assert.equal(state().currentUser.demoProviders.google, identity.id);
  state().signOutToAuth();
  assert.equal((await select()).ok, true);
  assert.equal(state().authStage, 'signedIn');
  assert.equal(state().currentUser.id, 'usr-cust-1');
});

test('owner signup collects a password and every branch location before creating a review request', async () => {
  state().signOutToAuth();
  const locations = [
    { name: 'Colombo', location: { label: 'Colombo', lat: 6.927, lng: 79.861 } },
    { name: 'Kandy', location: { label: 'Kandy', lat: 7.29, lng: 80.63 } },
  ];
  const password = 'Owner-demo-test-password';
  const owner = { name: 'New salon owner', phone: '0779912345', accountRole: 'OWNER', salonName: 'New salon', password, confirmPassword: password };
  assert.equal((await state().startSignUp({ ...owner, salonLocations: [locations[0], { name: 'Kandy', location: null }] })).ok, false);
  assert.equal((await state().startSignUp({ ...owner, salonLocations: locations })).ok, true);
  assert.equal((await state().verifyOtpAndEnter('123456')).ok, true);
  assert.equal(state().role, 'owner');
  const branches = state().branches.filter((item) => item.ownerId === state().currentUser.id);
  assert.deepEqual(branches.map((item) => item.name), ['Colombo', 'Kandy']);
  assert.ok(branches.every((item) => !isPublishedBranch(item)));
  state().signOutToAuth();
  assert.equal((await state().signInWithPassword({ identifier: owner.phone, password, rememberMe: true })).ok, true);

  const path = require.resolve('../src/store/mockAppStore.ts');
  delete require.cache[path];
  const restarted = require(path);
  await restarted.restoreDemoAuth();
  const restored = restarted.useMockAppStore.getState();
  assert.equal(restored.authStage, 'signedIn');
  assert.equal(restored.role, 'owner');
  assert.deepEqual(restored.branches.filter((item) => item.ownerId === restored.currentUser.id).map((item) => item.name), ['Colombo', 'Kandy']);
  restored.signOutToAuth();
  assert.equal(await readRememberedDemoSession(), null);
  delete require.cache[path];
  const afterLogout = require(path);
  await afterLogout.restoreDemoAuth();
  assert.equal(afterLogout.useMockAppStore.getState().authStage, 'splash');
  delete require.cache[path];
});

test('Remember me rotates the expiring session and sign-out clears it', async () => {
  state().signOutToAuth();
  const signIn = (rememberMe) => state().signInWithPassword({ identifier: 'nimal@gmail.com', password: DEMO_ACCOUNT_PASSWORD, rememberMe });
  assert.equal((await signIn(true)).ok, true);
  const original = state().demoSession;
  assert.equal((await readRememberedDemoSession()).refreshId, original.refreshId);
  now = original.expiresAt;
  state().renewDemoSession();
  const refreshed = state().demoSession;
  assert.equal(state().authStage, 'signedIn');
  assert.notEqual(refreshed.accessId, original.accessId);
  assert.notEqual(refreshed.refreshId, original.refreshId);
  assert.equal((await readRememberedDemoSession()).refreshId, refreshed.refreshId);
  state().signOutToAuth();
  assert.equal(await readRememberedDemoSession(), null);
  assert.equal((await signIn(false)).ok, true);
  assert.equal(await readRememberedDemoSession(), null);
  now = state().demoSession.expiresAt;
  state().renewDemoSession();
  assert.equal(state().authStage, 'auth');
});

test('an admin-provisioned salon owner can set a password without registering new branches', async () => {
  state().quickDemoLogin('superAdmin');
  const phone = '0779912367';
  const location = { label: 'Colombo', lat: 6.927, lng: 79.861 };
  assert.ok(state().createSalonAsAdmin({ name: 'Admin salon', ownerName: 'Provisioned owner', phone, locations: [{ name: 'Main', location }] }));
  const owner = state().registeredUsers.find((user) => user.phone === phone);
  const ownerBranches = () => state().branches.filter((item) => item.ownerId === owner.id);
  const [branch] = ownerBranches();
  state().signOutToAuth();
  const password = 'Provisioned-demo-password';
  const signup = { name: owner.name, phone, password, confirmPassword: password, accountRole: 'OWNER' };
  assert.deepEqual(await state().startSignUp({ ...signup, accountRole: 'CUSTOMER' }), { ok: false, errorKey: 'ui.auth.useOwnerSignup' });
  assert.equal((await state().startSignUp(signup)).ok, true);
  assert.equal((await state().verifyOtpAndEnter('123456')).ok, true);
  assert.equal(state().currentUser.id, owner.id);
  assert.equal(state().role, 'owner');
  assert.deepEqual(ownerBranches().map((item) => item.id), [branch.id]);
  assert.ok(isPublishedBranch(ownerBranches()[0]));
});

test('drawer close freezes the ledger and preserves an existing next-day opening', () => {
  setState({ openingPettyCash: { [branchKey(today)]: 1000, [branchKey(tomorrow)]: 400 } });
  assert.equal(addExpense(), true);
  const expense = state().dailyExpenses[0];
  const close = { countedCash: 900, nextDayCash: 600 };
  setState({ bookings: [booking('active', {})] });
  assert.equal(state().verifyCashier(branchId, today, close), false);
  assert.equal(state().removeQueueBooking('active'), true);
  assert.equal(state().verifyCashier(branchId, today, close), true);
  assert.equal(state().verifyCashier(branchId, today, close), false);
  assert.equal(addExpense(), false);
  assert.equal(state().voidExpense(expense.id), false);
  assert.equal(state().updatePettyCash(branchId, today, { opening: 100 }), false);
  assert.equal(state().recordStaffAdvance('st-1', 200), false);
  assert.equal(state().openingPettyCash[branchKey(tomorrow)], 400);
  const verification = state().cashierVerifications[branchKey(today)];
  assert.equal(verification.expectedCash, 900);
  const report = summarizeBranchPeriod({
    branchId, startIso: today, endIso: today, bookings: state().bookings, expenses: state().dailyExpenses,
    payouts: state().barberPayouts, openings: state().openingPettyCash, closingAdjustments: state().closingPettyCashAdjustments,
    verifiedCarry: verification.nextDayCash,
  });
  assert.equal(report.nextDayCash, 600);

  state().quickDemoLogin('manager');
  assert.equal(state().reopenCashier(branchId, today), false);
  state().quickDemoLogin('owner');
  assert.equal(state().reopenCashier(branchId, today), true);
  assert.equal(state().voidExpense(expense.id), true);
  assert.equal(state().dailyExpenses[0].voidedBy.id, state().currentUser.id);
  assert.equal(state().cashierReopenHistory[0].close.countedCash, 900);
  assert.equal(state().openingPettyCash[branchKey(tomorrow)], 400);
  const cash = summarizePettyCash(branchId, today, state().bookings, state().dailyExpenses,
    state().openingPettyCash, state().closingPettyCashAdjustments, state().barberPayouts);
  assert.equal(cash.closing, 1000);
});

test('owner can resolve stale bookings before closing an old drawer', () => {
  setState({ bookings: [booking('stale', { isoDate: yesterday, status: 'PENDING' }), booking('today')] });
  assert.equal(state().cancelExpiredBookings(branchId, today), 0);
  assert.equal(state().cancelExpiredBookings(branchId, yesterday), 1);
  assert.deepEqual(state().bookings.map((item) => item.status), ['CANCELLED', 'APPROVED']);
  assert.equal(state().verifyCashier(branchId, yesterday, { countedCash: 500, nextDayCash: 200 }), true);
  assert.equal(state().openingPettyCash[branchKey(today)], 200);
  assert.equal(state().reopenCashier(branchId, yesterday), true);
  assert.equal(state().openingPettyCash[branchKey(today)], undefined);
});

test('past earnings keep their rates and settlements post to the worked branch', () => {
  const barber = member();
  setState({
    bookings: [
      booking('a', { isoDate: yesterday, status: 'COMPLETED' }),
      booking('b', { isoDate: yesterday, branchId: 'br-2', status: 'COMPLETED', amount: 2000 }),
      booking('c', { isoDate: today, status: 'COMPLETED' }),
    ],
    staff: state().staff.map((item) => item.id === barber.id ? {
      ...item, commissionType: 'PERCENT', commissionValue: 40, bonusEnabled: true,
    } : item),
  });
  useBonusSettingsStore.getState().setTiers(barber.ownerId, [{ min: 2500, max: null, rate: 5 }]);
  assert.equal(state().updateStaffMember(barber.id, { ...member(), commissionValue: 50 }), true);
  assert.equal(state().saveOwnerBonusTiers([{ min: 0, max: null, rate: 10 }]), true);
  const balances = getStaffPayBalances(summarizeStaffWorkdays(member(), state().bookings, [], [], today, state().staffWorkdays), []);
  assert.equal(balances.find((day) => day.date === today).base, 500);
  assert.equal(balances.find((day) => day.date === today).bonus, 100);
  const worked = balances.filter((day) => day.date === yesterday);
  assert.deepEqual(worked.map((day) => [day.branchIds[0], day.base, day.bonus]), [
    [branchId, 400, 50], ['br-2', 800, 100],
  ]);
  const selected = worked[1];
  assert.equal(state().verifyCashier('br-2', today, { countedCash: 0, nextDayCash: 0 }), true);
  assert.equal(state().settleStaffDays(barber.id, [payWorkdayKey(selected)], 900), null);
  assert.equal(state().reopenCashier('br-2', today), true);
  assert.equal(state().settleStaffDays(barber.id, [payWorkdayKey(selected)], 900), 900);
  const payout = state().barberPayouts[0];
  assert.equal(payout.branchId, 'br-2');
  assert.equal(state().voidPayout(payout.id), true);
  assert.equal(state().settleStaffDays(barber.id, [payWorkdayKey(selected)], 900), 900);
});

test('daily staff pay is retained without a booking and remains one daily amount after a branch change', () => {
  const receptionist = state().staff.find((item) => item.role === 'RECEPTIONIST');
  const staffId = receptionist.id;
  setState({ staff: state().staff.map((item) => item.id === staffId ? { ...item, commissionType: 'DAILY', commissionValue: 1500 } : item) });
  state().recordWorkdays();
  assert.equal(state().assignStaffBranch(staffId, 'br-2'), true);
  state().recordWorkdays();
  assert.equal(state().updateStaffMember(staffId, { ...member(staffId), commissionValue: 1750 }), true);
  now += 86400000;
  const pastDays = summarizeStaffWorkdays(member(staffId), [], [], [], tomorrow, state().staffWorkdays)
    .filter((day) => day.date === today);
  assert.equal(pastDays.length, 2);
  assert.equal(pastDays.reduce((sum, day) => sum + day.base, 0), 1750);
});

test('salary advances carry forward and are reversible in settlement order', () => {
  setState({
    staff: state().staff.map((item) => item.id === 'st-1' ? {
      ...item, commissionType: 'DAILY', commissionValue: 3000, bonusEnabled: false,
    } : item),
    bookings: [booking('yesterday', { isoDate: yesterday, status: 'COMPLETED' }), booking('today', { status: 'COMPLETED' })],
    barberPayouts: [{ id: 'advance', barberId: 'st-1', branchId, amount: 5000, date: yesterday, paidOn: yesterday, type: 'ADVANCE' }],
  });
  assert.equal(state().settleStaffDays('st-1', [today + ':' + branchId], 1000), 1000);
  assert.equal(getStaffAdvances('st-1', state().barberPayouts, today)[0].remaining, 0);
  assert.equal(state().voidPayout('advance'), false);
  const paidToday = state().barberPayouts.find((item) => item.date === today);
  assert.equal(state().voidPayout(paidToday.id), true);
  assert.equal(getStaffAdvances('st-1', state().barberPayouts, today)[0].remaining, 2000);
});

test('duplicate invitations are rejected and renewal and revocation respect ownership', () => {
  const invite = {
    identifier: 'audit-invite@example.test', customName: 'Audit Member', role: 'BARBER',
    specialty: '', hasSmartphone: true, commissionType: 'DAILY', commissionValue: 1000, assignedBranchId: null,
  };
  assert.equal(state().addStaffMemberByIdentifier(invite).ok, true);
  const invited = state().staff[0];
  assert.equal(state().addStaffMemberByIdentifier({ ...invite, identifier: invite.identifier.toUpperCase() }).ok, false);
  assert.equal(state().addStaffMemberByIdentifier({ ...invite, identifier: 'second@example.test' }).ok, true);
  assert.notEqual(state().staff[0].userId, invited.userId);
  now += 1000;
  assert.equal(state().resendStaffInvite(invited.id), true);
  assert.equal(member(invited.id).invitedAt, now);
  state().quickDemoLogin('customer');
  state().declineMyStaffInvite(invited.id);
  assert.equal(member(invited.id).inviteStatus, 'PENDING');
  state().quickDemoLogin('owner');
  assert.equal(state().removeStaffMember(invited.id), 'removed');
  assert.equal(state().resendStaffInvite(invited.id), false);
});

test('all three dictionaries share the same keys and interpolation variables', () => {
  const { en } = require('../src/i18n/en.ts');
  for (const language of ['si', 'ta']) {
    const dictionary = require('../src/i18n/' + language + '.ts')[language];
    assert.deepEqual(Object.keys(dictionary).sort(), Object.keys(en).sort());
    for (const key of Object.keys(en)) {
      assert.deepEqual(dictionary[key].match(/\{\w+\}/g)?.sort(), en[key].match(/\{\w+\}/g)?.sort(), language + ' ' + key);
    }
  }
});

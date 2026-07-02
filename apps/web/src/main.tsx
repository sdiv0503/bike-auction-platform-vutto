import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity,
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  CreditCard,
  Edit3,
  Eye,
  Filter,
  Gavel,
  History,
  LayoutDashboard,
  LoaderCircle,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  User,
  WalletCards
} from 'lucide-react';
import { io } from 'socket.io-client';
import './styles.css';

const API_URL = (import.meta.env.VITE_API_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (input: { client_id: string; callback: (response: { credential?: string }) => void }) => void;
          renderButton: (element: HTMLElement, options: { theme: string; size: string; width: number }) => void;
        };
      };
    };
  }
}

type AuctionStatus = 'DRAFT' | 'SCHEDULED' | 'LIVE' | 'CLOSED' | 'SETTLED' | 'CANCELLED';

type Auction = {
  id: string;
  title: string;
  make: string;
  model: string;
  year: number;
  mileage: number;
  location: string;
  condition: string;
  description: string;
  currentPriceCents: number;
  startingPriceCents: number;
  reservePriceCents?: number;
  minIncrementCents: number;
  status: AuctionStatus;
  startsAt: string;
  endsAt: string;
  antiSnipeExtensionCount: number;
  photos: { url: string }[];
  bids?: Bid[];
  currentHighBid?: Bid;
  _count?: { bids: number; watches: number };
};

type Bid = {
  id: string;
  amountCents: number;
  acceptedAt: string;
  bidderId?: string;
  bidder: { id?: string; displayName: string };
};

type UserSession = {
  id: string;
  email: string;
  displayName: string;
  role: 'BUYER' | 'ADMIN';
};

type Profile = UserSession & {
  paymentVerifiedAt: string | null;
  defaultPaymentMethodId: string | null;
  createdAt: string;
  bids: Array<Bid & { auction: Auction; hold?: { status: string; amountCents: number } }>;
  watches: Array<{ id: string; auction: Auction }>;
  notifications: Array<{ id: string; title: string; body: string; type: string; createdAt: string }>;
  depositHolds: Array<{
    id: string;
    amountCents: number;
    status: string;
    bid: { amountCents: number; auction: { id: string; title: string; status: AuctionStatus } };
  }>;
};

type BusyKey = 'login' | 'filter' | 'auction' | 'profile' | 'bid' | 'watch' | 'admin';

type AuctionForm = {
  title: string;
  vin: string;
  make: string;
  model: string;
  year: string;
  mileage: string;
  location: string;
  condition: string;
  description: string;
  startingPrice: string;
  reservePrice: string;
  minIncrement: string;
  photoUrl: string;
  startsAt: string;
  endsAt: string;
};

function money(cents: number) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(
    cents / 100
  );
}

function timeLeft(endsAt: string) {
  const ms = new Date(endsAt).getTime() - Date.now();
  if (ms <= 0) return 'closed';
  const hours = Math.floor(ms / 3_600_000);
  const minutes = Math.floor((ms % 3_600_000) / 60_000);
  const seconds = Math.floor((ms % 60_000) / 1000);
  if (hours > 0) return `${hours}h ${minutes.toString().padStart(2, '0')}m`;
  return `${minutes}m ${seconds.toString().padStart(2, '0')}s`;
}

function statusLabel(status: AuctionStatus) {
  return status.toLowerCase().replace(/^\w/, (letter) => letter.toUpperCase());
}

function toLocalInputValue(date: Date) {
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}

function emptyAuctionForm(): AuctionForm {
  const now = new Date();
  return {
    title: '',
    vin: '',
    make: '',
    model: '',
    year: String(now.getFullYear()),
    mileage: '0',
    location: '',
    condition: '',
    description: '',
    startingPrice: '5000',
    reservePrice: '',
    minIncrement: '250',
    photoUrl: '',
    startsAt: toLocalInputValue(now),
    endsAt: toLocalInputValue(new Date(now.getTime() + 24 * 60 * 60 * 1000))
  };
}

function formFromAuction(auction: Auction): AuctionForm {
  return {
    title: auction.title,
    vin: '',
    make: auction.make,
    model: auction.model,
    year: String(auction.year),
    mileage: String(auction.mileage),
    location: auction.location,
    condition: auction.condition,
    description: auction.description,
    startingPrice: String(Math.round(auction.startingPriceCents / 100)),
    reservePrice: auction.reservePriceCents ? String(Math.round(auction.reservePriceCents / 100)) : '',
    minIncrement: String(Math.round(auction.minIncrementCents / 100)),
    photoUrl: auction.photos?.[0]?.url ?? '',
    startsAt: toLocalInputValue(new Date(auction.startsAt)),
    endsAt: toLocalInputValue(new Date(auction.endsAt))
  };
}

function auctionPayload(form: AuctionForm, includeVin: boolean) {
  return {
    title: form.title.trim(),
    ...(includeVin ? { vin: form.vin.trim() } : {}),
    make: form.make.trim(),
    model: form.model.trim(),
    year: Number(form.year),
    mileage: Number(form.mileage),
    location: form.location.trim(),
    condition: form.condition.trim(),
    description: form.description.trim(),
    startingPriceCents: Math.round(Number(form.startingPrice) * 100),
    reservePriceCents: form.reservePrice ? Math.round(Number(form.reservePrice) * 100) : undefined,
    minIncrementCents: Math.round(Number(form.minIncrement) * 100),
    photoUrl: form.photoUrl.trim() || undefined,
    startsAt: new Date(form.startsAt).toISOString(),
    endsAt: new Date(form.endsAt).toISOString()
  };
}

function friendlyError(error: unknown) {
  if (!(error instanceof Error)) return 'Something went wrong. Please try again.';
  if (error.message.includes('Failed to fetch')) return `Cannot reach the API at ${API_URL}. Check VITE_API_URL and confirm the API /health endpoint is live.`;
  if (error.message.includes('minimum acceptable bid')) return error.message;
  if (error.message.includes('high bidder')) return 'You are already leading this auction.';
  if (error.message.includes('payment method')) return 'Sign in with the seeded bidder account or add a verified test payment method.';
  if (error.message.includes('Unauthorized')) return 'Your session expired. Please sign in again.';
  return error.message;
}

function App() {
  const [token, setToken] = useState('');
  const [user, setUser] = useState<UserSession | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [email, setEmail] = useState('bidder@example.com');
  const [password, setPassword] = useState('Password123!');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<AuctionStatus | 'ALL'>('ALL');
  const [make, setMake] = useState('ALL');
  const [auctions, setAuctions] = useState<Auction[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Auction | null>(null);
  const [bidDollars, setBidDollars] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [view, setView] = useState<'market' | 'profile' | 'ops'>('market');
  const [busy, setBusy] = useState<Record<BusyKey, boolean>>({
    login: false,
    filter: false,
    auction: false,
    profile: false,
    bid: false,
    watch: false,
    admin: false
  });
  const [, tick] = useState(0);

  const socket = useMemo(() => io(API_URL, { autoConnect: true }), []);
  const active = selected ?? auctions[0] ?? null;
  const makes = useMemo(() => ['ALL', ...Array.from(new Set(auctions.map((auction) => auction.make))).sort()], [auctions]);
  const watchIds = useMemo(() => new Set(profile?.watches.map((watch) => watch.auction.id) ?? []), [profile]);
  const nextMinimum = active ? active.currentPriceCents + active.minIncrementCents : 0;
  const bidAmountCents = Math.round(Number(bidDollars) * 100);
  const bidTooLow = Boolean(active && bidDollars && Number.isFinite(bidAmountCents) && bidAmountCents < nextMinimum);
  const canBid = Boolean(token && active?.status === 'LIVE' && bidDollars && Number.isFinite(bidAmountCents) && !bidTooLow && !busy.bid);

  function setBusyKey(key: BusyKey, value: boolean) {
    setBusy((current) => ({ ...current, [key]: value }));
  }

  function showNotice(message: string) {
    setError('');
    setNotice(message);
  }

  function showError(message: string) {
    setNotice('');
    setError(message);
  }

  async function api<T>(path: string, options: RequestInit = {}, authToken = token): Promise<T> {
    const response = await fetch(`${API_URL}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...options.headers
      }
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(Array.isArray(body.message) ? body.message.join(', ') : body.message ?? 'Request failed.');
    return body as T;
  }

  async function loadAuctions() {
    setBusyKey('filter', true);
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (status !== 'ALL') params.set('status', status);
    if (make !== 'ALL') params.set('make', make);
    try {
      const response = await fetch(`${API_URL}/auctions?${params.toString()}`);
      if (!response.ok) throw new Error('Unable to load auctions.');
      const items = (await response.json()) as Auction[];
      setAuctions(items);
      if (!selectedId && items[0]) setSelectedId(items[0].id);
      if (items.length === 0) showNotice('No auctions match those filters.');
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('filter', false);
    }
  }

  async function loadAuction(id: string) {
    setBusyKey('auction', true);
    try {
      const response = await fetch(`${API_URL}/auctions/${id}`);
      if (!response.ok) throw new Error('Unable to load this auction.');
      setSelected((await response.json()) as Auction);
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('auction', false);
    }
  }

  async function loadProfile(authToken = token) {
    if (!authToken) return;
    setBusyKey('profile', true);
    try {
      setProfile(await api<Profile>('/auth/profile', {}, authToken));
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('profile', false);
    }
  }

  useEffect(() => {
    void loadAuctions();
  }, []);

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;
    const scriptId = 'google-identity-services';
    const initialize = () => {
      window.google?.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: (response) => {
          if (response.credential) void loginWithGoogle(response.credential);
        }
      });
      const button = document.getElementById('google-signin-button');
      if (button) window.google?.accounts.id.renderButton(button, { theme: 'outline', size: 'large', width: 320 });
    };

    const existing = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (existing) {
      initialize();
      return;
    }

    const script = document.createElement('script');
    script.id = scriptId;
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = initialize;
    document.head.appendChild(script);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => tick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    socket.on('auction:updated', (event: { auctionId: string; currentPriceCents: number; endsAt: string; extended?: boolean }) => {
      setAuctions((items) =>
        items.map((auction) =>
          auction.id === event.auctionId
            ? { ...auction, currentPriceCents: event.currentPriceCents, endsAt: event.endsAt }
            : auction
        )
      );
      if (event.extended) showNotice('Last-minute bid received. The auction clock was extended automatically.');
      if (selectedId === event.auctionId) void loadAuction(event.auctionId);
      if (token) void loadProfile();
    });
    return () => {
      socket.off('auction:updated');
    };
  }, [selectedId, socket, token]);

  useEffect(() => {
    if (!selectedId) return;
    socket.emit('auction:join', { auctionId: selectedId });
    void loadAuction(selectedId);
    return () => {
      socket.emit('auction:leave', { auctionId: selectedId });
    };
  }, [selectedId, socket]);

  async function login() {
    if (busy.login) return;
    setBusyKey('login', true);
    setError('');
    setNotice('Checking your credentials...');
    try {
      const body = await api<{ accessToken: string; user: UserSession }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password })
      });
      setToken(body.accessToken);
      setUser(body.user);
      showNotice(`Signed in as ${body.user.displayName}. You can now bid, watch auctions, and view your profile.`);
      setProfile(await api<Profile>('/auth/profile', {}, body.accessToken));
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('login', false);
    }
  }

  async function loginWithGoogle(idToken: string) {
    if (busy.login) return;
    setBusyKey('login', true);
    setError('');
    setNotice('Signing in with Google...');
    try {
      const body = await api<{ accessToken: string; user: UserSession }>('/auth/google', {
        method: 'POST',
        body: JSON.stringify({ idToken })
      });
      setToken(body.accessToken);
      setUser(body.user);
      showNotice(`Signed in with Google as ${body.user.displayName}.`);
      setProfile(await api<Profile>('/auth/profile', {}, body.accessToken));
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('login', false);
    }
  }

  async function placeBid() {
    if (!active) return;
    if (!token) {
      showError('Sign in before placing a bid.');
      return;
    }
    if (active.status !== 'LIVE') {
      showError('This auction is not live, so bidding is disabled.');
      return;
    }
    if (!bidDollars || !Number.isFinite(bidAmountCents) || bidAmountCents <= 0) {
      showError(`Enter a bid of at least ${money(nextMinimum)}.`);
      return;
    }
    if (bidAmountCents < nextMinimum) {
      showError(`Your bid is too low. The next minimum bid is ${money(nextMinimum)}.`);
      return;
    }
    if (busy.bid) return;
    setBusyKey('bid', true);
    setError('');
    setNotice('Submitting bid and verifying deposit hold...');
    try {
      const result = await api<{
        bid: Bid;
        auction: Auction;
        extended: boolean;
      }>(`/auctions/${active.id}/bids`, {
        method: 'POST',
        body: JSON.stringify({ amountCents: bidAmountCents })
      });
      const updatedSelected = {
        ...active,
        currentPriceCents: result.auction.currentPriceCents,
        endsAt: result.auction.endsAt,
        bids: [result.bid, ...(active.bids ?? [])],
        currentHighBid: result.bid
      };
      setSelected(updatedSelected);
      setAuctions((items) =>
        items.map((auction) =>
          auction.id === active.id
            ? {
                ...auction,
                currentPriceCents: result.auction.currentPriceCents,
                endsAt: result.auction.endsAt,
                _count: auction._count ? { ...auction._count, bids: auction._count.bids + 1 } : auction._count
              }
            : auction
        )
      );
      setBidDollars('');
      showNotice(result.extended ? 'Bid accepted. The auction was extended to prevent sniping.' : 'Bid accepted. You are now the high bidder.');
      await Promise.all([loadAuction(active.id), loadAuctions(), loadProfile()]);
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('bid', false);
    }
  }

  async function toggleWatch() {
    if (!active) return;
    if (!token) {
      showError('Sign in to save auctions to your watchlist.');
      return;
    }
    if (busy.watch) return;
    setBusyKey('watch', true);
    setError('');
    const watched = watchIds.has(active.id);
    try {
      await api(`/auctions/${active.id}/watch`, { method: watched ? 'DELETE' : 'POST' });
      showNotice(watched ? 'Removed from watchlist.' : 'Added to watchlist. You can find it on your profile page.');
      await loadProfile();
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('watch', false);
    }
  }

  async function transition(action: 'start' | 'close' | 'cancel' | 'settle' | 'extend') {
    if (!active) return;
    if (user?.role !== 'ADMIN') {
      showError('Admin controls require signing in as admin@example.com.');
      return;
    }
    if (busy.admin) return;
    setBusyKey('admin', true);
    setError('');
    setNotice(`Applying ${action}...`);
    try {
      await api(`/auctions/${active.id}/lifecycle`, {
        method: 'PATCH',
        body: JSON.stringify({ action, extendSeconds: 300 })
      });
      showNotice(`Auction ${action} action applied.`);
      await Promise.all([loadAuction(active.id), loadAuctions()]);
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('admin', false);
    }
  }

  async function saveAuction(form: AuctionForm, editingId: string | null) {
    if (user?.role !== 'ADMIN') {
      showError('Auction management is available only to admins.');
      return;
    }
    if (busy.admin) return;
    setBusyKey('admin', true);
    setError('');
    setNotice(editingId ? 'Saving auction changes...' : 'Creating auction...');
    try {
      const payload = auctionPayload(form, !editingId);
      if (!payload.title || !payload.make || !payload.model || !payload.location || !payload.condition || !payload.description) {
        throw new Error('Fill all required listing fields before saving.');
      }
      if (!editingId && !form.vin.trim()) throw new Error('VIN is required when creating an auction.');
      if (payload.endsAt <= payload.startsAt) throw new Error('Auction end time must be after the start time.');

      const saved = await api<Auction>(editingId ? `/auctions/${editingId}` : '/auctions', {
        method: editingId ? 'PATCH' : 'POST',
        body: JSON.stringify(payload)
      });
      showNotice(editingId ? 'Auction updated successfully.' : 'Auction created successfully.');
      setSelectedId(saved.id);
      await Promise.all([loadAuction(saved.id), loadAuctions()]);
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('admin', false);
    }
  }

  async function deleteAuction(id: string) {
    if (user?.role !== 'ADMIN') {
      showError('Auction deletion is available only to admins.');
      return;
    }
    if (busy.admin) return;
    setBusyKey('admin', true);
    setError('');
    setNotice('Deleting auction...');
    try {
      await api(`/auctions/${id}`, { method: 'DELETE' });
      showNotice('Auction deleted.');
      setSelected(null);
      setSelectedId(null);
      await loadAuctions();
    } catch (err) {
      showError(friendlyError(err));
    } finally {
      setBusyKey('admin', false);
    }
  }

  function signOut() {
    setToken('');
    setUser(null);
    setProfile(null);
    setView('market');
    showNotice('Signed out. Demo credentials are still filled in for quick testing.');
  }

  const leadingBidder = active?.currentHighBid?.bidder?.displayName ?? active?.bids?.[0]?.bidder.displayName ?? 'No bids yet';

  return (
    <main className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <Gavel size={26} />
          <div>
            <strong>Vutto Moto</strong>
            <span>Real-time verified auctions</span>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="Main navigation">
          <button className={view === 'market' ? 'active' : ''} onClick={() => setView('market')}>
            <Search size={17} /> Market
          </button>
          <button className={view === 'profile' ? 'active' : ''} onClick={() => setView('profile')}>
            <User size={17} /> Profile
          </button>
          <button className={view === 'ops' ? 'active' : ''} onClick={() => setView('ops')}>
            <LayoutDashboard size={17} /> Ops
          </button>
        </nav>

        <section className="login-panel">
          <div className="panel-title">
            <ShieldCheck size={18} />
            <span>{user ? `${user.displayName} (${user.role})` : 'Bidder sign in'}</span>
          </div>
          <input value={email} onChange={(event) => setEmail(event.target.value)} aria-label="Email" />
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} aria-label="Password" />
          <div className="button-row">
            <button onClick={() => void login()} disabled={busy.login}>
              {busy.login ? <LoaderCircle className="spin" size={17} /> : <ShieldCheck size={17} />}
              {token ? 'Refresh' : 'Sign in'}
            </button>
            {token ? (
              <button className="secondary-button" onClick={signOut} disabled={busy.login}>
                <LogOut size={17} /> Out
              </button>
            ) : null}
          </div>
          {GOOGLE_CLIENT_ID ? <div id="google-signin-button" className="google-signin-button" /> : null}
        </section>

        <section className="filter-panel">
          <div className="panel-title">
            <SlidersHorizontal size={18} />
            <span>Browse controls</span>
          </div>
          <label className="search">
            <Search size={18} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') void loadAuctions();
              }}
              placeholder="Search make, model, title"
            />
          </label>
          <div className="control-row">
            <label>
              <Filter size={15} />
              <select value={status} onChange={(event) => setStatus(event.target.value as AuctionStatus | 'ALL')}>
                <option value="ALL">All status</option>
                <option value="LIVE">Live</option>
                <option value="SCHEDULED">Scheduled</option>
                <option value="CLOSED">Closed</option>
                <option value="SETTLED">Settled</option>
              </select>
            </label>
            <label>
              <Gavel size={15} />
              <select value={make} onChange={(event) => setMake(event.target.value)}>
                {makes.map((item) => (
                  <option key={item} value={item}>
                    {item === 'ALL' ? 'All makes' : item}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <button className="ghost-button" onClick={() => void loadAuctions()} disabled={busy.filter}>
            {busy.filter ? <LoaderCircle className="spin" size={17} /> : <RefreshCw size={17} />}
            {busy.filter ? 'Loading...' : 'Apply filters'}
          </button>
        </section>

        <section className="auction-list">
          {auctions.map((auction) => (
            <button
              className={`auction-row ${active?.id === auction.id ? 'selected' : ''}`}
              key={auction.id}
              onClick={() => {
                setView('market');
                setSelectedId(auction.id);
              }}
              disabled={busy.auction && active?.id === auction.id}
            >
              <img src={auction.photos?.[0]?.url} alt="" />
              <span>
                <strong>
                  {auction.year} {auction.make} {auction.model}
                </strong>
                <small>{auction.location}</small>
              </span>
              <b>{money(auction.currentPriceCents)}</b>
            </button>
          ))}
        </section>
      </aside>

      <section className="workspace">
        {notice ? <div className="toast success">{notice}</div> : null}
        {error ? <div className="toast error">{error}</div> : null}

        {view === 'market' && active ? (
          <>
            <section className="hero">
              <img
                src={
                  active.photos?.[0]?.url ??
                  'https://images.unsplash.com/photo-1558981285-6f0c94958bb6?auto=format&fit=crop&w=1400&q=85'
                }
                alt={active.title}
              />
              <div className="hero-copy">
                <div className="status-line">
                  <span className={`status-pill ${active.status.toLowerCase()}`}>{statusLabel(active.status)}</span>
                  <span>{active.location}</span>
                  <span>{active.mileage.toLocaleString()} mi</span>
                </div>
                <h1>{active.title}</h1>
                <p>{active.condition}</p>
                <div className="hero-actions">
                  <button onClick={() => void toggleWatch()} disabled={busy.watch}>
                    {busy.watch ? <LoaderCircle className="spin" size={18} /> : <Eye size={18} />}
                    {watchIds.has(active.id) ? 'Watching' : 'Watch'}
                  </button>
                  <button onClick={() => setView('profile')}>
                    <History size={18} /> Bid history
                  </button>
                </div>
              </div>
            </section>

            <section className="metric-strip">
              <Metric icon={<Gavel size={18} />} label="Current bid" value={money(active.currentPriceCents)} />
              <Metric icon={<WalletCards size={18} />} label="Next minimum" value={money(nextMinimum)} />
              <Metric icon={<Clock size={18} />} label="Time left" value={timeLeft(active.endsAt)} />
              <Metric icon={<Activity size={18} />} label="Activity" value={`${active.bids?.length ?? active._count?.bids ?? 0} bids`} />
              <Metric icon={<Eye size={18} />} label="Watchers" value={`${active._count?.watches ?? 0}`} />
            </section>

            <div className="content-grid">
              <section className="panel listing-panel">
                <div className="section-heading">
                  <div>
                    <span>Verified listing</span>
                    <h2>Bike details</h2>
                  </div>
                  <strong>{leadingBidder}</strong>
                </div>
                <p>{active.description}</p>
                <dl>
                  <div>
                    <dt>VIN</dt>
                    <dd>Shown to verified bidders</dd>
                  </div>
                  <div>
                    <dt>Reserve</dt>
                    <dd>{active.reservePriceCents ? money(active.reservePriceCents) : 'No reserve'}</dd>
                  </div>
                  <div>
                    <dt>Anti-sniping</dt>
                    <dd>{active.antiSnipeExtensionCount} extensions</dd>
                  </div>
                </dl>
                <div className="photo-grid">
                  {(active.photos ?? []).slice(0, 3).map((photo) => (
                    <img key={photo.url} src={photo.url} alt={active.title} />
                  ))}
                </div>
              </section>

              <aside className="panel bid-card">
                <div className="section-heading compact">
                  <div>
                    <span>Atomic bid engine</span>
                    <h2>Place bid</h2>
                  </div>
                  <Lock size={20} />
                </div>
                <input
                  inputMode="decimal"
                  value={bidDollars}
                  onChange={(event) => setBidDollars(event.target.value)}
                  placeholder={`${nextMinimum / 100}`}
                  disabled={busy.bid || active.status !== 'LIVE'}
                />
                <button disabled={!canBid} onClick={() => void placeBid()}>
                  {busy.bid ? <LoaderCircle className="spin" size={18} /> : <Gavel size={18} />}
                  {busy.bid ? 'Submitting...' : 'Submit bid'}
                </button>
                <p className={bidTooLow ? 'inline-help danger' : 'inline-help'}>
                  {token
                    ? active.status === 'LIVE'
                      ? `Enter ${money(nextMinimum)} or more. Button locks while your bid is submitted.`
                      : 'This auction is not live right now.'
                    : 'Sign in with the seeded bidder account to unlock bidding.'}
                </p>
                <div className="payment-note">
                  <CreditCard size={18} />
                  Test-mode deposit hold: {money(Math.max(10_000, Math.ceil(Number(bidDollars || nextMinimum / 100) * 10)))}
                </div>
                <div className="history">
                  {(active.bids ?? []).slice(0, 8).map((bid) => (
                    <div key={bid.id}>
                      <span>{bid.bidder.displayName}</span>
                      <strong>{money(bid.amountCents)}</strong>
                    </div>
                  ))}
                </div>
              </aside>
            </div>
          </>
        ) : null}

        {view === 'profile' ? <ProfileView profile={profile} user={user} loading={busy.profile} onRefresh={() => void loadProfile()} /> : null}
        {view === 'ops' ? (
          <OpsView
            auctions={auctions}
            user={user}
            active={active}
            loading={busy.admin}
            onSelect={(auctionId) => {
              setSelectedId(auctionId);
              setView('ops');
            }}
            onTransition={transition}
            onSave={saveAuction}
            onDelete={deleteAuction}
          />
        ) : null}
      </section>
    </main>
  );
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div>
      <span>
        {icon} {label}
      </span>
      <strong>{value}</strong>
    </div>
  );
}

function ProfileView({
  profile,
  user,
  loading,
  onRefresh
}: {
  profile: Profile | null;
  user: UserSession | null;
  loading: boolean;
  onRefresh: () => void;
}) {
  const isAdmin = user?.role === 'ADMIN';

  if (!user) {
    return (
      <section className="empty-state">
        <User size={34} />
        <h2>Sign in to view your profile</h2>
        <p>Buyers can track bids and saved auctions. Admins can review operational account activity.</p>
      </section>
    );
  }

  if (!profile) {
    return (
      <section className="empty-state">
        <button onClick={onRefresh} disabled={loading}>
          {loading ? <LoaderCircle className="spin" size={17} /> : <RefreshCw size={17} />}
          {loading ? 'Loading profile...' : 'Load profile'}
        </button>
      </section>
    );
  }

  return (
    <section className="profile-page">
      <div className="page-heading">
        <div>
          <span>Account management</span>
          <h1>{profile.displayName}</h1>
          <p>{profile.email} - {profile.role === 'ADMIN' ? 'Administrator' : 'Registered bidder'}</p>
        </div>
        <div className="verification-card">
          <CheckCircle2 size={22} />
          <strong>{isAdmin ? 'Operator account' : profile.paymentVerifiedAt ? 'Payment verified' : 'Payment pending'}</strong>
          <span>{isAdmin ? 'Access to inventory and lifecycle controls' : profile.defaultPaymentMethodId ?? 'Add a verified payment method before bidding'}</span>
        </div>
      </div>

      <section className="profile-summary">
        <Metric icon={<Gavel size={18} />} label={isAdmin ? 'Managed access' : 'Bids placed'} value={`${profile.bids.length}`} />
        <Metric icon={<Eye size={18} />} label={isAdmin ? 'Inventory watches' : 'Watching'} value={`${profile.watches.length}`} />
        <Metric icon={<Bell size={18} />} label="Notifications" value={`${profile.notifications.length}`} />
        <Metric icon={<CreditCard size={18} />} label={isAdmin ? 'Payment ops' : 'Deposit holds'} value={`${profile.depositHolds.length}`} />
      </section>

      <div className="profile-grid">
        <section className="panel">
          <div className="section-heading compact">
            <div>
              <span>{isAdmin ? 'Operator visibility' : 'Recent activity'}</span>
              <h2>{isAdmin ? 'Account activity' : 'Bid history'}</h2>
            </div>
            <History size={20} />
          </div>
          <div className="stack-list">
            {profile.bids.length === 0 ? <p className="muted-copy">{isAdmin ? 'Admins usually manage auctions from Ops.' : 'No bids placed yet.'}</p> : null}
            {profile.bids.map((bid) => (
              <article key={bid.id}>
                <img src={bid.auction.photos?.[0]?.url} alt="" />
                <div>
                  <strong>{bid.auction.title}</strong>
                  <span>
                    {money(bid.amountCents)} - {statusLabel(bid.auction.status)}
                  </span>
                </div>
                <b>{bid.auction.currentHighBid?.bidderId === profile.id ? 'Leading' : 'Outbid'}</b>
              </article>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="section-heading compact">
            <div>
              <span>{isAdmin ? 'Market monitoring' : 'Saved auctions'}</span>
              <h2>{isAdmin ? 'Watched inventory' : 'Watchlist'}</h2>
            </div>
            <Eye size={20} />
          </div>
          <div className="stack-list">
            {profile.watches.length === 0 ? <p className="muted-copy">No watched auctions yet.</p> : null}
            {profile.watches.map((watch) => (
              <article key={watch.id}>
                <img src={watch.auction.photos?.[0]?.url} alt="" />
                <div>
                  <strong>{watch.auction.title}</strong>
                  <span>
                    {money(watch.auction.currentPriceCents)} - {timeLeft(watch.auction.endsAt)}
                  </span>
                </div>
                <b>{watch.auction._count?.bids ?? 0} bids</b>
              </article>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="section-heading compact">
            <div>
              <span>Realtime alerts</span>
              <h2>Notifications</h2>
            </div>
            <Bell size={20} />
          </div>
          <div className="notice-list">
            {profile.notifications.map((item) => (
              <article key={item.id}>
                <strong>{item.title}</strong>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="panel">
          <div className="section-heading compact">
            <div>
              <span>Payment verification</span>
              <h2>{isAdmin ? 'Payment overview' : 'Deposit holds'}</h2>
            </div>
            <CreditCard size={20} />
          </div>
          <div className="hold-list">
            {profile.depositHolds.length === 0 ? <p className="muted-copy">{isAdmin ? 'No bidder deposit holds on this account.' : 'No deposit holds yet.'}</p> : null}
            {profile.depositHolds.map((hold) => (
              <div key={hold.id}>
                <span>{hold.bid.auction.title}</span>
                <strong>
                  {money(hold.amountCents)} - {hold.status}
                </strong>
              </div>
            ))}
          </div>
        </section>
      </div>
    </section>
  );
}

function OpsView({
  auctions,
  user,
  active,
  loading,
  onSelect,
  onTransition,
  onSave,
  onDelete
}: {
  auctions: Auction[];
  user: UserSession | null;
  active: Auction | null;
  loading: boolean;
  onSelect: (auctionId: string) => void;
  onTransition: (action: 'start' | 'close' | 'cancel' | 'settle' | 'extend') => Promise<void>;
  onSave: (form: AuctionForm, editingId: string | null) => Promise<void>;
  onDelete: (auctionId: string) => Promise<void>;
}) {
  const live = auctions.filter((auction) => auction.status === 'LIVE').length;
  const totalBids = auctions.reduce((sum, auction) => sum + (auction._count?.bids ?? auction.bids?.length ?? 0), 0);
  const scheduled = auctions.filter((auction) => auction.status === 'SCHEDULED').length;
  const closed = auctions.filter((auction) => auction.status === 'CLOSED' || auction.status === 'SETTLED').length;
  const [editingId, setEditingId] = useState<string | null>(active?.id ?? null);
  const [form, setForm] = useState<AuctionForm>(active ? formFromAuction(active) : emptyAuctionForm());

  useEffect(() => {
    if (active && editingId === active.id) setForm(formFromAuction(active));
  }, [active?.id]);

  function setField(field: keyof AuctionForm, value: string) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  function editAuction(auction: Auction) {
    setEditingId(auction.id);
    setForm(formFromAuction(auction));
    onSelect(auction.id);
  }

  function newAuction() {
    setEditingId(null);
    setForm(emptyAuctionForm());
  }

  if (!user) {
    return (
      <section className="empty-state">
        <LayoutDashboard size={34} />
        <h2>Sign in to access operations</h2>
        <p>Admins can manage listings and auction lifecycle. Bidders can continue using Market and Profile.</p>
      </section>
    );
  }

  if (user.role !== 'ADMIN') {
    return (
      <section className="ops-page">
        <div className="page-heading">
          <div>
            <span>Buyer view</span>
            <h1>Operations are staff-only</h1>
            <p>Your account is set up for bidding. Use Market to place bids and Profile to track your history.</p>
          </div>
        </div>
        <section className="metric-strip inline">
          <Metric icon={<Activity size={18} />} label="Live auctions" value={`${live}`} />
          <Metric icon={<CalendarClock size={18} />} label="Scheduled" value={`${scheduled}`} />
          <Metric icon={<Gavel size={18} />} label="Total bids" value={`${totalBids}`} />
        </section>
        <div className="content-grid single-column">
          <section className="panel">
            <div className="section-heading compact">
              <div>
                <span>What you can do</span>
                <h2>Bidder workspace</h2>
              </div>
            </div>
            <div className="ops-help-grid">
              <div><strong>Market</strong><span>Browse live auctions, watch listings, and place bids.</span></div>
              <div><strong>Profile</strong><span>Review bid history, notifications, watchlist, and deposit holds.</span></div>
              <div><strong>Realtime updates</strong><span>Prices and bid history update automatically when auctions move.</span></div>
            </div>
          </section>
        </div>
      </section>
    );
  }

  return (
    <section className="ops-page">
      <div className="page-heading">
        <div>
          <span>Admin console</span>
          <h1>Inventory operations</h1>
          <p>Create listings, edit auction details, manage lifecycle state, and monitor live inventory.</p>
        </div>
      </div>
      <section className="metric-strip inline">
        <Metric icon={<Activity size={18} />} label="Live auctions" value={`${live}`} />
        <Metric icon={<CalendarClock size={18} />} label="Scheduled" value={`${scheduled}`} />
        <Metric icon={<CheckCircle2 size={18} />} label="Closed/settled" value={`${closed}`} />
        <Metric icon={<Gavel size={18} />} label="Total bids" value={`${totalBids}`} />
        <Metric icon={<CalendarClock size={18} />} label="Inventory" value={`${auctions.length}`} />
      </section>

      <div className="ops-grid">
        <section className="panel inventory-panel">
          <div className="section-heading compact">
            <div>
              <span>Inventory</span>
              <h2>Listings</h2>
            </div>
            <button className="icon-command" onClick={newAuction} disabled={loading} title="Create new auction">
              <Plus size={18} /> New
            </button>
          </div>
          <div className="inventory-list">
            {auctions.map((auction) => (
              <button
                key={auction.id}
                className={editingId === auction.id ? 'inventory-row selected' : 'inventory-row'}
                onClick={() => editAuction(auction)}
                disabled={loading}
              >
                <img src={auction.photos?.[0]?.url} alt="" />
                <span>
                  <strong>{auction.title}</strong>
                  <small>{statusLabel(auction.status)} - {auction.location}</small>
                </span>
                <b>{money(auction.currentPriceCents)}</b>
              </button>
            ))}
          </div>
        </section>

        <section className="panel editor-panel">
          <div className="section-heading compact">
            <div>
              <span>{editingId ? 'Edit listing' : 'Create listing'}</span>
              <h2>{editingId ? active?.title ?? 'Auction details' : 'New auction'}</h2>
            </div>
          </div>

          <div className="admin-form">
            <label>Title<input value={form.title} onChange={(event) => setField('title', event.target.value)} /></label>
            <label>VIN<input value={form.vin} onChange={(event) => setField('vin', event.target.value)} disabled={Boolean(editingId)} placeholder={editingId ? 'VIN cannot be changed after creation' : 'Unique VIN'} /></label>
            <label>Make<input value={form.make} onChange={(event) => setField('make', event.target.value)} /></label>
            <label>Model<input value={form.model} onChange={(event) => setField('model', event.target.value)} /></label>
            <label>Year<input type="number" value={form.year} onChange={(event) => setField('year', event.target.value)} /></label>
            <label>Mileage<input type="number" value={form.mileage} onChange={(event) => setField('mileage', event.target.value)} /></label>
            <label>Location<input value={form.location} onChange={(event) => setField('location', event.target.value)} /></label>
            <label>Starting price ($)<input type="number" value={form.startingPrice} onChange={(event) => setField('startingPrice', event.target.value)} /></label>
            <label>Reserve ($)<input type="number" value={form.reservePrice} onChange={(event) => setField('reservePrice', event.target.value)} /></label>
            <label>Increment ($)<input type="number" value={form.minIncrement} onChange={(event) => setField('minIncrement', event.target.value)} /></label>
            <label>Starts at<input type="datetime-local" value={form.startsAt} onChange={(event) => setField('startsAt', event.target.value)} /></label>
            <label>Ends at<input type="datetime-local" value={form.endsAt} onChange={(event) => setField('endsAt', event.target.value)} /></label>
            <label className="span-2">Photo URL<input value={form.photoUrl} onChange={(event) => setField('photoUrl', event.target.value)} /></label>
            <label className="span-2">Condition<input value={form.condition} onChange={(event) => setField('condition', event.target.value)} /></label>
            <label className="span-2">Description<textarea value={form.description} onChange={(event) => setField('description', event.target.value)} /></label>
          </div>

          <div className="admin-actions spaced">
            <button disabled={loading} onClick={() => void onSave(form, editingId)}>
              {loading ? <LoaderCircle className="spin" size={17} /> : <Save size={17} />}
              {editingId ? 'Save changes' : 'Create auction'}
            </button>
            {editingId ? (
              <button className="danger-button" disabled={loading} onClick={() => void onDelete(editingId)}>
                <Trash2 size={17} /> Delete
              </button>
            ) : null}
          </div>

          {editingId ? (
            <div className="lifecycle-panel">
              <div className="section-heading compact">
                <div>
                  <span>Lifecycle</span>
                  <h2>State controls</h2>
                </div>
              </div>
              <div className="admin-actions">
                {(['start', 'extend', 'close', 'settle', 'cancel'] as const).map((action) => (
                  <button key={action} disabled={!active || loading} onClick={() => void onTransition(action)}>
                    {loading ? 'Working...' : action}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      </div>
    </section>
  );
}

createRoot(document.getElementById('root')!).render(<App />);

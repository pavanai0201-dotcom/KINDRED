
import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { supabase, ensureAnonymousSession } from "./supabase";
import {
  Activity, AlertTriangle, ArrowRight, Check, CheckCircle2,
  ChevronDown, Clock3, HeartHandshake, HeartPulse, HelpCircle,
  Languages, MapPin, Printer, Radio, Shield, ShieldCheck,
  Ticket, Users, Volume2, X, Zap, Monitor, UserRound,
  Navigation, HandHeart, EyeOff, LockKeyhole
} from "lucide-react";
import "./style.css";

const categories = [
  { name: "Medical assistance", desc: "First aid or urgent medical support", icon: HeartPulse },
  { name: "Separated from family", desc: "Reconnect safely at a staffed help point", icon: Users },
  { name: "Feeling unsafe", desc: "Get help from trained event personnel", icon: ShieldCheck },
  { name: "Directions & access", desc: "Find a route, facility or accessible exit", icon: Navigation },
  { name: "I want to help", desc: "Offer support to someone nearby", icon: HandHeart }
];

const defaultZones = [
  "Zone A · Main entrance",
  "Zone B · Food court",
  "Zone C · Parking",
  "Zone D · Exhibition hall",
  "Zone E · Medical centre"
];

function App() {
  const [tab, setTab] = useState("citizen");
  const [requests, setRequests] = useState([]);
  const [zoneRows, setZoneRows] = useState([]);
  const [currentUserId, setCurrentUserId] = useState(null);
  const [dbLoading, setDbLoading] = useState(true);
  const [category, setCategory] = useState("Medical assistance");
  const [zone, setZone] = useState(defaultZones[1]);
  const [details, setDetails] = useState("");
  const [latest, setLatest] = useState(null);
  const [notice, setNotice] = useState("");
  const [kioskStep, setKioskStep] = useState("home");
  const [kioskLang, setKioskLang] = useState("English");
  const [filter, setFilter] = useState("All");
  const [blocked, setBlocked] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // -----------------------------------------
  // DATABASE INITIALIZATION + REALTIME
  // -----------------------------------------

  useEffect(() => {
    let mounted = true;
    let channel;

    async function loadKindred() {
      try {
        const session = await ensureAnonymousSession();

        if (!mounted) return;

        setCurrentUserId(session.user.id);

        const { data: zonesData, error: zonesError } = await supabase
          .from("assistance_zones")
          .select("id, name, description")
          .eq("active", true)
          .order("name");

        if (zonesError) throw zonesError;

        if (!mounted) return;

        setZoneRows(zonesData || []);

        if (zonesData?.length) {
          const currentZoneExists = zonesData.some(
            z => `${z.name} · ${z.description}` === zone
          );

          if (!currentZoneExists) {
            setZone(`${zonesData[1]?.name || zonesData[0].name} · ${zonesData[1]?.description || zonesData[0].description}`);
          }
        }

        const { data: requestData, error: requestError } = await supabase
          .from("assistance_requests")
          .select(`
            id,
            request_code,
            requester_id,
            assigned_volunteer_id,
            category,
            description,
            status,
            risk_status,
            created_at,
            completed_at,
            zone_id,
            assistance_zones (
              name,
              description
            )
          `)
          .order("created_at", { ascending: false });

        if (requestError) throw requestError;

        if (!mounted) return;

        const formatted = (requestData || []).map(row => ({
          dbId: row.id,
          id: row.request_code,
          requesterId: row.requester_id,
          assignedVolunteerId: row.assigned_volunteer_id,
          type: row.category,
          detail: row.description || "Assistance requested.",
          zone: `${row.assistance_zones?.name || "Unknown zone"} · ${row.assistance_zones?.description || ""}`,
          status: row.status,
          time: new Date(row.created_at).toLocaleTimeString(),
          risk: row.risk_status,
          completedAt: row.completed_at
        }));

        setRequests(formatted);
        setDbLoading(false);

        console.log("KINDRED database loaded successfully!");
        console.log("Requests loaded:", formatted.length);

      } catch (error) {
        console.error("KINDRED database error:", error);

        if (mounted) {
          setNotice("Database error: " + error.message);
          setDbLoading(false);
        }
      }
    }

    loadKindred();

    channel = supabase
      .channel("kindred-live-requests")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "assistance_requests"
        },
        () => {
          loadKindred();
        }
      )
      .subscribe();

    return () => {
      mounted = false;
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  // -----------------------------------------
  // DASHBOARD STATISTICS
  // -----------------------------------------

  const active = requests.filter(
    r => r.status !== "Completed"
  ).length;

  const completed = requests.filter(
    r => r.status === "Completed"
  ).length;

  const flagged = requests.filter(
    r => r.risk === "Flagged"
  ).length;

  const selected = requests.find(
    r => r.id === latest?.id
  );

  const displayZones = useMemo(() => {
    if (!zoneRows.length) return defaultZones;

    return zoneRows.map(
      z => `${z.name} · ${z.description}`
    );
  }, [zoneRows]);

  // -----------------------------------------
  // SECURE TOKEN GENERATION
  // -----------------------------------------

  async function generateSecureToken() {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);

    const rawToken = Array.from(bytes)
      .map(b => b.toString(16).padStart(2, "0"))
      .join("");

    const hashBuffer = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(rawToken)
    );

    const tokenHash = Array.from(new Uint8Array(hashBuffer))
      .map(b => b.toString(16).padStart(2, "0"))
      .join("");

    return { rawToken, tokenHash };
  }

  // -----------------------------------------
  // CREATE DATABASE REQUEST
  // -----------------------------------------

  async function createRequest(
    source = "Web portal",
    chosenCategory = category,
    chosenZone = zone
  ) {
    if (submitting) return null;

    if (!currentUserId) {
      setNotice("Connecting to KINDRED. Please try again in a moment.");
      return null;
    }

    if (blocked) {
      setNotice("This demo session is temporarily rate-limited.");
      return null;
    }

    const existing = requests.filter(
      r => r.requesterId === currentUserId && r.status !== "Completed"
    ).length;

    if (existing >= 3) {
      setBlocked(true);
      setNotice("Rate limit triggered. Please ask the help desk.");
      return null;
    }

    const selectedZoneName = chosenZone.split(" · ")[0];

    const selectedZone = zoneRows.find(
      z => z.name === selectedZoneName
    );

    if (!selectedZone) {
      setNotice("The selected assistance zone could not be found.");
      return null;
    }

    setSubmitting(true);

    try {
      const { rawToken, tokenHash } = await generateSecureToken();

      const { data, error } = await supabase
        .from("assistance_requests")
        .insert({
          requester_id: currentUserId,
          category: chosenCategory,
          description:
            details.trim() ||
            "Assistance requested. No personal details supplied.",
          zone_id: selectedZone.id,
          status: "Open",
          risk_status: "Normal",
          token_hash: tokenHash
        })
        .select(`
          id,
          request_code,
          requester_id,
          category,
          description,
          status,
          risk_status,
          created_at,
          zone_id,
          assistance_zones (
            name,
            description
          )
        `)
        .single();

      if (error) throw error;

      const item = {
        dbId: data.id,
        id: data.request_code,
        requesterId: data.requester_id,
        token: rawToken,
        type: data.category,
        detail: data.description || "Assistance requested.",
        zone: `${data.assistance_zones?.name || selectedZone.name} · ${data.assistance_zones?.description || selectedZone.description}`,
        status: data.status,
        time: "Just now",
        risk: data.risk_status,
        source
      };

      setRequests(prev => [
        item,
        ...prev.filter(r => r.dbId !== item.dbId)
      ]);

      setLatest(item);
      setDetails("");
      setNotice("Your anonymous request has been saved to KINDRED!");

      console.log("Request successfully saved:", data.request_code);

      return item;

    } catch (error) {
      console.error("Request creation failed:", error);
      setNotice("Could not create request: " + error.message);
      return null;

    } finally {
      setSubmitting(false);
    }
  }

  // -----------------------------------------
  // ACCEPT REQUEST
  // -----------------------------------------

  async function acceptRequest(r) {
    if (!r.dbId) {
      setNotice("This request has no database record.");
      return;
    }

    try {
      const { error } = await supabase
        .from("assistance_requests")
        .update({
          status: "Accepted",
          assigned_volunteer_id: currentUserId
        })
        .eq("id", r.dbId)
        .eq("status", "Open");

      if (error) throw error;

      setRequests(prev =>
        prev.map(item =>
          item.dbId === r.dbId
            ? { ...item, status: "Accepted", assignedVolunteerId: currentUserId }
            : item
        )
      );

      setNotice(`${r.id} accepted. Meet at the designated public help point.`);

    } catch (error) {
      console.error("Accept failed:", error);
      setNotice("Could not accept request: " + error.message);
    }
  }

  // -----------------------------------------
  // COMPLETE REQUEST
  // -----------------------------------------

  async function completeRequest(r) {
    if (!r.dbId) {
      setNotice("This request has no database record.");
      return;
    }

    try {
      const { error } = await supabase
        .from("assistance_requests")
        .update({
          status: "Completed",
          completed_at: new Date().toISOString()
        })
        .eq("id", r.dbId)
        .eq("status", "Accepted");

      if (error) throw error;

      setRequests(prev =>
        prev.map(item =>
          item.dbId === r.dbId
            ? {
                ...item,
                status: "Completed",
                completedAt: "Just now"
              }
            : item
        )
      );

      setNotice(`${r.id} completed successfully.`);

    } catch (error) {
      console.error("Complete failed:", error);
      setNotice("Could not complete request: " + error.message);
    }
  }

  // -----------------------------------------
  // KIOSK
  // -----------------------------------------

  async function kioskSubmit() {
    const item = await createRequest("Kiosk", category, zone);

    if (item) {
      setKioskStep("ticket");
    }
  }

  function speak(text) {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(
        new SpeechSynthesisUtterance(text)
      );
    } else {
      setNotice("Voice guidance is not supported in this browser.");
    }
  }

  function printTicket() {
    window.print();
  }

  // -----------------------------------------
  // NAVIGATION
  // -----------------------------------------

  const nav = [
    ["citizen", "Citizen portal", UserRound],
    ["volunteer", "Volunteer desk", HeartHandshake],
    ["admin", "Safety dashboard", Shield],
    ["kiosk", "Kiosk mode", Monitor]
  ];

  return (
    <div className="app-shell">

      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">
            <HeartHandshake size={21} />
          </div>
          <div>
            <b>KINDRED</b>
            <small>COMMUNITY ASSISTANCE</small>
          </div>
        </div>

        <div className="side-label">WORKSPACE</div>

        <nav>
          {nav.map(([id, label, Icon]) => (
            <button
              key={id}
              className={`nav-item ${tab === id ? "active" : ""}`}
              onClick={() => {
                setTab(id);
                setNotice("");
              }}
            >
              <Icon size={17} />
              <span>{label}</span>
              {id === "admin" && flagged > 0 && (
                <i className="nav-count">{flagged}</i>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="privacy-card">
            <div className="privacy-icon">
              <EyeOff size={17} />
            </div>
            <b>Privacy by design</b>
            <p>No GPS. No public identity. No movement history.</p>
            <span>
              <span className="live-dot"></span>
              DEMO SYSTEM ACTIVE
            </span>
          </div>

          <div className="side-foot">
            PROTOTYPE v0.2 <span>·</span> EVENT NETWORK
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="mobile-brand">
            <div className="brand-mark">
              <HeartHandshake size={18} />
            </div>
            <b>KINDRED</b>
          </div>

          <div className="breadcrumb">
            Workspace <span>/</span>
            {nav.find(n => n[0] === tab)?.[1]}
          </div>

          <div className="top-right">
            <span className="system-status">
              <i className="live-dot"></i>
              {dbLoading ? "CONNECTING..." : "SYSTEM OPERATIONAL"}
            </span>
            <div className="avatar">D</div>
          </div>
        </header>

        {notice && (
          <div className="toast">
            <CheckCircle2 size={16} />
            {notice}
            <button onClick={() => setNotice("")}>
              <X size={15} />
            </button>
          </div>
        )}

        {/* CITIZEN PORTAL */}

        {tab === "citizen" && (
          <section className="page">
            <div className="eyebrow">
              ANONYMOUS COMMUNITY SUPPORT
              <span>•</span> 01 / CITIZEN
            </div>

            <div className="page-heading">
              <div>
                <h1>How can we <em>help?</em></h1>
                <p>
                  Request assistance without sharing who you are or where you move.
                </p>
              </div>
              <div className="privacy-pill">
                <LockKeyhole size={14} />
                No personal details required
              </div>
            </div>

            <div className="notice-strip">
              <ShieldCheck size={18} />
              <div>
                <b>Your privacy is protected</b>
                <span>
                  We don't ask for your name, phone number or live location.
                  Choose a public help zone instead.
                </span>
              </div>
            </div>

            <div className="section-head">
              <div>
                <h2>Choose the kind of help you need</h2>
                <p>
                  Select one category to create a temporary assistance request.
                </p>
              </div>
              <span className="step-label">STEP 01 — REQUEST</span>
            </div>

            <div className="category-grid">
              {categories.map(({ name, desc, icon: Icon }) => (
                <button
                  key={name}
                  className={`category-card ${category === name ? "chosen" : ""}`}
                  onClick={() => setCategory(name)}
                >
                  <div className="category-icon">
                    <Icon size={20} />
                  </div>
                  <div className="category-copy">
                    <b>{name}</b>
                    <span>{desc}</span>
                  </div>
                  <div className="radio-dot">
                    {category === name && <Check size={12} />}
                  </div>
                </button>
              ))}
            </div>

            <div className="form-grid">
              <div className="field">
                <label>PUBLIC ASSISTANCE ZONE</label>
                <div className="select-wrap">
                  <MapPin size={16} />
                  <select
                    value={zone}
                    onChange={e => setZone(e.target.value)}
                  >
                    {displayZones.map(z => (
                      <option key={z}>{z}</option>
                    ))}
                  </select>
                  <ChevronDown size={15} />
                </div>
                <small>
                  Choose the nearest marked help point. This is not GPS tracking.
                </small>
              </div>

              <div className="field">
                <label>OPTIONAL DETAILS</label>
                <textarea
                  value={details}
                  onChange={e => setDetails(e.target.value)}
                  maxLength={140}
                  placeholder="Add only what a helper needs to know (optional)..."
                />
                <small>
                  {details.length}/140 · Please don't include personal details.
                </small>
              </div>
            </div>

            <div className="action-row">
              <div className="micro-trust">
                <LockKeyhole size={14} />
                Temporary request · Auto-expires after the event
              </div>
              <button
                className="primary-btn"
                disabled={submitting || dbLoading}
                onClick={() => createRequest()}
              >
                <span>
                  {submitting ? "Submitting..." : "Submit anonymous request"}
                </span>
                <ArrowRight size={17} />
              </button>
            </div>

            {latest && (
              <div className="ticket-panel">
                <div className="ticket-left">
                  <div className="eyebrow">YOUR REQUEST TOKEN</div>
                  <h2>{latest.id}</h2>
                  {latest.token && (
                    <p>
                      One-time token: <b>{latest.token}</b>
                    </p>
                  )}
                  <p>
                    {latest.type} <span>·</span> {latest.zone}
                  </p>
                  <div className="status-line">
                    <i className="live-dot" />
                    {selected?.status || latest.status || "Open"} · Keep this token safe
                  </div>
                </div>
                <div className="ticket-right">
                  <Ticket size={29} />
                  <span>ONE-TIME<br />ASSISTANCE TOKEN</span>
                </div>
              </div>
            )}

            {dbLoading && (
              <p className="safety-note">Connecting to the KINDRED database...</p>
            )}
          </section>
        )}

        {/* VOLUNTEER PORTAL */}

        {tab === "volunteer" && (
          <section className="page">
            <div className="eyebrow">
              COMMUNITY RESPONSE NETWORK
              <span>•</span> 02 / VOLUNTEER
            </div>

            <div className="page-heading">
              <div>
                <h1>Help is <em>closer.</em></h1>
                <p>
                  Review requests in your assigned event zones.
                  Meet only at designated public help points.
                </p>
              </div>
              <div className="volunteer-badge">
                <span className="live-dot" />
                DEMO RESPONSE DESK
              </div>
            </div>

            <div className="metric-row">
              <Metric
                icon={Activity}
                label="OPEN REQUESTS"
                value={requests.filter(r => r.status === "Open").length}
              />
              <Metric
                icon={Clock3}
                label="IN PROGRESS"
                value={requests.filter(r => r.status === "Accepted").length}
              />
              <Metric
                icon={CheckCircle2}
                label="COMPLETED"
                value={completed}
              />
            </div>

            <div className="section-head">
              <div>
                <h2>Assistance queue</h2>
                <p>
                  Requests show only the category, zone and temporary token.
                </p>
              </div>
              <button
                className="subtle-btn"
                onClick={() => setFilter(filter === "All" ? "Open" : "All")}
              >
                {filter === "All" ? "All requests" : "Open only"}
                <ChevronDown size={14} />
              </button>
            </div>

            <div className="request-list">
              {dbLoading ? (
                <p>Loading requests...</p>
              ) : requests.filter(r => filter === "All" || r.status === "Open").length === 0 ? (
                <p>No assistance requests available yet.</p>
              ) : (
                requests
                  .filter(r => filter === "All" || r.status === "Open")
                  .map(r => (
                    <RequestCard
                      key={r.dbId || r.id}
                      r={r}
                      onAccept={() => acceptRequest(r)}
                      onComplete={() => completeRequest(r)}
                    />
                  ))
              )}
            </div>

            <div className="safety-note">
              <ShieldCheck size={18} />
              <div>
                <b>Volunteer safety protocol</b>
                <p>
                  Never ask for identity or contact details. Do not approach
                  isolated locations. For medical or safety emergencies,
                  involve authorized event responders.
                </p>
              </div>
            </div>
          </section>
        )}

        {/* ADMIN DASHBOARD */}

        {tab === "admin" && (
          <section className="page">
            <div className="eyebrow">
              TRUST, SAFETY & RELIABILITY
              <span>•</span> 03 / CONTROL ROOM
            </div>

            <div className="page-heading">
              <div>
                <h1>Safety <em>overview.</em></h1>
                <p>
                  Monitor assistance activity and review suspicious patterns
                  without tracking individuals.
                </p>
              </div>
              <div className="privacy-pill">
                <Radio size={14} />
                LIVE DATABASE FEED
              </div>
            </div>

            <div className="metric-row four">
              <Metric icon={Activity} label="TOTAL REQUESTS" value={requests.length} />
              <Metric icon={Clock3} label="ACTIVE REQUESTS" value={active} />
              <Metric icon={CheckCircle2} label="RESOLVED" value={completed} />
              <Metric icon={AlertTriangle} label="FLAGGED" value={flagged} alert={flagged > 0} />
            </div>

            <div className="admin-grid">
              <div className="panel">
                <div className="panel-head">
                  <div>
                    <h2>Request monitoring</h2>
                    <p>Temporary request records · No identity data</p>
                  </div>
                  <span className="live-tag">LIVE</span>
                </div>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>REQUEST</th>
                        <th>CATEGORY</th>
                        <th>ZONE</th>
                        <th>STATUS</th>
                      </tr>
                    </thead>
                    <tbody>
                      {requests.map(r => (
                        <tr key={r.dbId || r.id}>
                          <td className="token-cell">{r.id}</td>
                          <td>{r.type}</td>
                          <td>{r.zone.split(" · ")[0]}</td>
                          <td>
                            <span className={`status ${r.status.toLowerCase()}`}>
                              {r.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!requests.length && (
                    <p>No requests have been submitted yet.</p>
                  )}
                </div>
              </div>

              <div className="panel risk-panel">
                <div className="panel-head">
                  <div>
                    <h2>Safety engine</h2>
                    <p>Rule-based prototype checks</p>
                  </div>
                  <Shield size={18} />
                </div>

                <div className="risk-item">
                  <div className="risk-symbol">
                    <ShieldCheck size={17} />
                  </div>
                  <div>
                    <b>Identity minimization</b>
                    <span>No name or phone fields in request flow</span>
                  </div>
                  <i className="check-state">PASS</i>
                </div>

                <div className="risk-item">
                  <div className="risk-symbol">
                    <MapPin size={17} />
                  </div>
                  <div>
                    <b>Location privacy</b>
                    <span>Zone selection only · GPS not requested</span>
                  </div>
                  <i className="check-state">PASS</i>
                </div>

                <div className="risk-item">
                  <div className="risk-symbol">
                    <Zap size={17} />
                  </div>
                  <div>
                    <b>Rate limiting</b>
                    <span>Maximum 3 active requests per demo session</span>
                  </div>
                  <i className="check-state">DEMO</i>
                </div>

                <div className="risk-item">
                  <div className="risk-symbol warning">
                    <AlertTriangle size={17} />
                  </div>
                  <div>
                    <b>Anomaly review</b>
                    <span>{flagged} request(s) currently flagged for review</span>
                  </div>
                  <i className={flagged ? "flag-state" : "check-state"}>
                    {flagged ? "REVIEW" : "CLEAR"}
                  </i>
                </div>
              </div>
            </div>

            <div className="panel abuse-panel">
              <div>
                <div className="eyebrow">DEMO SECURITY TEST</div>
                <h2>Simulate suspicious activity</h2>
                <p>
                  Trigger a rate-limit event to demonstrate how repeated
                  requests from one temporary demo channel are slowed down.
                  This is a prototype rule, not production-grade identity verification.
                </p>
              </div>

              <button
                className="danger-btn"
                onClick={() => {
                  setBlocked(true);
                  setNotice(
                    "Demo abuse simulation: this channel is rate-limited."
                  );
                }}
              >
                <AlertTriangle size={16} />
                Trigger rate-limit demo
              </button>

              <button
                className="subtle-btn"
                onClick={() => {
                  setBlocked(false);
                  setNotice("Demo rate limit reset.");
                }}
              >
                Reset demo
              </button>
            </div>
          </section>
        )}

        {/* SMARTPHONE-FREE KIOSK */}

        {tab === "kiosk" && (
          <section className="page kiosk-page">
            <div className="eyebrow">
              SMARTPHONE-FREE ACCESS
              <span>•</span> 04 / PUBLIC KIOSK
            </div>

            <div className="page-heading">
              <div>
                <h1>Help, without a <em>phone.</em></h1>
                <p>
                  A physical-first interface for visitors who prefer not to use smartphones.
                </p>
              </div>
              <div className="privacy-pill">
                <Monitor size={14} />
                KIOSK SIMULATION
              </div>
            </div>

            <div className="kiosk-shell">
              <div className="kiosk-top">
                <div className="kiosk-brand">
                  <div className="brand-mark">
                    <HeartHandshake size={19} />
                  </div>
                  <div>
                    <b>KINDRED HELP POINT</b>
                    <small>PUBLIC EVENT ASSISTANCE</small>
                  </div>
                </div>

                <div className="language-control">
                  <Languages size={16} />
                  <select
                    value={kioskLang}
                    onChange={e => setKioskLang(e.target.value)}
                  >
                    <option>English</option>
                    <option>Tamil</option>
                    <option>Hindi</option>
                  </select>
                </div>
              </div>

              {kioskStep === "home" && (
                <div className="kiosk-content">
                  <div className="kiosk-welcome">
                    <div className="kiosk-orb">
                      <HandHeart size={33} />
                    </div>
                    <div>
                      <span>WELCOME · வணக்கம்</span>
                      <h2>What do you need help with?</h2>
                      <p>
                        Touch one of the large buttons below.
                        You do not need a phone or personal details.
                      </p>
                    </div>
                    <button
                      className="audio-btn"
                      onClick={() => speak(
                        "Welcome to Kindred. Choose the type of help you need. You do not need a phone or personal details."
                      )}
                    >
                      <Volume2 size={19} />
                      Hear instructions
                    </button>
                  </div>

                  <div className="kiosk-options">
                    {categories.slice(0, 4).map(({ name, icon: Icon }) => (
                      <button
                        key={name}
                        onClick={() => {
                          setCategory(name);
                          setKioskStep("zone");
                        }}
                      >
                        <Icon size={27} />
                        <b>{name}</b>
                        <ArrowRight size={18} />
                      </button>
                    ))}
                  </div>

                  <div className="kiosk-human">
                    <Users size={19} />
                    <div>
                      <b>Prefer to speak to someone?</b>
                      <span>
                        Ask the event team at any staffed help desk.
                      </span>
                    </div>
                    <span className="staff-open">STAFFED HELP AVAILABLE</span>
                  </div>
                </div>
              )}

              {kioskStep === "zone" && (
                <div className="kiosk-content">
                  <button
                    className="back-link"
                    onClick={() => setKioskStep("home")}
                  >
                    ← Back to help categories
                  </button>

                  <div className="kiosk-welcome">
                    <div className="kiosk-orb">
                      <MapPin size={31} />
                    </div>
                    <div>
                      <span>STEP 02 · PUBLIC HELP POINT</span>
                      <h2>Which area are you at?</h2>
                      <p>
                        Select the nearest marked assistance zone.
                        We do not use GPS or track your movement.
                      </p>
                    </div>
                  </div>

                  <div className="zone-options">
                    {displayZones.map(z => (
                      <button
                        className={zone === z ? "selected" : ""}
                        key={z}
                        onClick={() => setZone(z)}
                      >
                        <MapPin size={19} />
                        {z}
                        {zone === z && <Check size={18} />}
                      </button>
                    ))}
                  </div>

                  <button
                    className="primary-btn kiosk-submit"
                    disabled={submitting || dbLoading}
                    onClick={kioskSubmit}
                  >
                    {submitting ? "Creating ticket..." : "Create anonymous help ticket"}
                    <ArrowRight size={18} />
                  </button>
                </div>
              )}

              {kioskStep === "ticket" && latest && (
                <div className="kiosk-content ticket-success">
                  <div className="success-check">
                    <Check size={34} />
                  </div>
                  <span>REQUEST CREATED</span>
                  <h2>Your help ticket is ready.</h2>
                  <p>
                    Please keep this ticket and wait at the selected public help point.
                  </p>

                  <div className="print-ticket">
                    <div>
                      <small>KINDRED · ASSISTANCE TICKET</small>
                      <h1>{latest.id}</h1>
                      <b>{latest.type}</b>
                      <span>{latest.zone}</span>
                      {latest.token && (
                        <small>One-time token: {latest.token}</small>
                      )}
                      <small>
                        Show this token to the event volunteer. No identity required.
                      </small>
                    </div>
                    <Ticket size={35} />
                  </div>

                  <div className="ticket-actions">
                    <button className="primary-btn" onClick={printTicket}>
                      <Printer size={17} />
                      Print ticket
                    </button>
                    <button
                      className="outline-btn"
                      onClick={() => {
                        setKioskStep("home");
                        setDetails("");
                        setNotice("Kiosk is ready for the next visitor.");
                      }}
                    >
                      Finish
                    </button>
                  </div>
                </div>
              )}

              <div className="kiosk-footer">
                <span>
                  <LockKeyhole size={13} />
                  NO PERSONAL DATA REQUIRED
                </span>
                <span>
                  <i className="live-dot" />
                  HELP NETWORK ONLINE · DEMO
                </span>
              </div>
            </div>

            <p className="kiosk-disclaimer">
              Prototype simulation: ticket printing uses your browser's print dialog.
              A deployed kiosk would connect to a physical printer and staffed event network.
            </p>
          </section>
        )}

        <footer className="footer">
          <span>© 2026 KINDRED COMMUNITY NETWORK</span>
          <span>
            BUILT AROUND PRIVACY
            <b>●</b>
            DESIGNED FOR PEOPLE
          </span>
        </footer>
      </main>
    </div>
  );
}

// -----------------------------------------
// REUSABLE COMPONENTS
// -----------------------------------------

function Metric({ icon: Icon, label, value, alert }) {
  return (
    <div className="metric">
      <div className="metric-icon">
        <Icon size={18} />
      </div>
      <div>
        <span>{label}</span>
        <strong className={alert ? "alert-number" : ""}>
          {value}
        </strong>
      </div>
    </div>
  );
}

function RequestCard({ r, onAccept, onComplete }) {
  return (
    <div className="request-card">
      <div className="request-type-icon">
        <HelpCircle size={20} />
      </div>

      <div className="request-main">
        <div className="request-title">
          <b>{r.type}</b>
          <span className={`status ${r.status.toLowerCase()}`}>
            {r.status}
          </span>
          {r.risk === "Flagged" && (
            <span className="status flagged">Review</span>
          )}
        </div>

        <p>{r.detail}</p>

        <div className="request-meta">
          <span>
            <Ticket size={13} />
            {r.id}
          </span>
          <span>
            <MapPin size={13} />
            {r.zone}
          </span>
          <span>
            <Clock3 size={13} />
            {r.time}
          </span>
        </div>
      </div>

      <div className="request-actions">
        {r.status === "Open" ? (
          <button className="primary-btn small" onClick={onAccept}>
            Accept <ArrowRight size={14} />
          </button>
        ) : r.status === "Accepted" ? (
          <button className="outline-btn small" onClick={onComplete}>
            <Check size={14} />
            Complete
          </button>
        ) : (
          <span className="done-label">
            <CheckCircle2 size={15} />
            Resolved
          </span>
        )}
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);

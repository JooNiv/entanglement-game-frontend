import { useState, useEffect, useRef } from 'react'
import { CButton, CModal, CCard, CCardContent, CCardActions, CCardTitle, CTabButtons } from '@cscfi/csc-ui-react'

const LoginForm = ({ setShowAdminModal, backendUrl, setIsAdmin, setToken }) => {

    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');

    const handleAdminLogin = async () => {
        if (!username || !password) return;

        const creds = btoa(`${username}:${password}`);
        const res = await fetch(`${backendUrl}/admin/login`, {
            method: "POST",
            headers: { Authorization: `Basic ${creds}` },
        });

        if (res.ok) {
            const data = await res.json();
            localStorage.setItem("adminToken", data.token);
            setIsAdmin(true);
            setToken(data.token);

            alert("Admin mode activated");
        } else {
            alert("Invalid credentials");
        }
    }

    const submit = () => {
        handleAdminLogin();
        setPassword('')
        setUsername('')
        setShowAdminModal(false)
    }

    const cancel = () => {
        setPassword('')
        setUsername('')
        setShowAdminModal(false)
    }
    return (
        <CCard>
            <CCardContent>
                <CCardTitle className="font-bold">Admin</CCardTitle>
                <div className="flex flex-col gap-2 mt-2">
                    <input
                        className="px-3 py-2 border rounded"
                        placeholder="Username"
                        value={username}
                        onChange={e => setUsername(e.target.value)}
                        autoFocus
                    />
                    <input
                        type="password"
                        className="px-3 py-2 border rounded"
                        placeholder="Password"
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                    />
                </div>
            </CCardContent>
            <CCardActions>
                <CButton type="button" onClick={cancel}>Cancel</CButton>
                <CButton type="button" onClick={submit} className="ml-auto">Login</CButton>
            </CCardActions>
        </CCard>
    )
}

const formatTime = (ts) => ts ? new Date(ts * 1000).toLocaleString() : "unknown"

const LUMI_DEVICES = { q50: "Q50", q20: "Q20" }

const LumiConnection = ({ backendUrl, token, showAdminModal, refreshDevice }) => {

    const [lumi, setLumi] = useState(null)
    const [firecrestToken, setFirecrestToken] = useState('')
    const [account, setAccount] = useState('')
    const [partition, setPartition] = useState('q_fiqci')
    const [busy, setBusy] = useState(false)
    const prefilled = useRef(false)
    const prevDevice = useRef(null)

    const busyOnLumi = lumi && (
        Object.values(lumi.devices || {}).some(d => d.layout === "loading") || (lumi.active_jobs || []).length > 0 ||
        Object.values(lumi.workers || {}).some(w => w.batches > 0 || w.jobs.some(job => job.state !== "RUNNING"))
    )

    const fetchStatus = async () => {
        try {
            const res = await fetch(`${backendUrl}/lumi/auth/status`, {
                method: "GET",
                headers: { "X-Token": token },
            });
            if (res.ok) {
                const data = await res.json();
                setLumi(data);
                if (!prefilled.current) {
                    setAccount(data.account || '');
                    if (data.partition) setPartition(data.partition);
                    prefilled.current = true;
                }
            }
        } catch (error) {
            console.error("Error fetching LUMI status:", error);
        }
    }

    // Poll quickly while layouts load or jobs run, slowly otherwise
    useEffect(() => {
        if (!showAdminModal) return;
        const first = setTimeout(fetchStatus, 0);
        const id = setInterval(fetchStatus, busyOnLumi ? 2000 : 30000);
        return () => {
            clearTimeout(first);
            clearInterval(id);
        };
    }, [showAdminModal, busyOnLumi]);

    // The backend switches to a LUMI device once its layout has loaded
    useEffect(() => {
        if (prevDevice.current && lumi?.device && prevDevice.current !== lumi.device) {
            refreshDevice();
        }
        prevDevice.current = lumi?.device;
    }, [lumi?.device]);

    const connect = async () => {
        if (!firecrestToken.trim() || !account.trim()) {
            alert("Token and project are required");
            return;
        }
        setBusy(true);
        try {
            const res = await fetch(`${backendUrl}/lumi/auth/connect`, {
                body: JSON.stringify({ token: firecrestToken.trim(), account: account.trim(), partition }),
                method: "POST",
                headers: { "Content-Type": "application/json", "X-Token": token },
            });
            const data = await res.json().catch(() => null);
            if (res.ok) {
                setLumi(data);
                if (data.state === "ready") setFirecrestToken('');
            } else {
                alert(`Failed to connect to LUMI: ${data?.detail || res.status}`);
            }
        } catch (error) {
            console.error("Error connecting to LUMI:", error);
        }
        setBusy(false);
    }

    const post = async (path, body) => {
        setBusy(true);
        try {
            const res = await fetch(`${backendUrl}${path}`, {
                body: body ? JSON.stringify(body) : undefined,
                method: "POST",
                headers: { "Content-Type": "application/json", "X-Token": token },
            });
            const data = await res.json().catch(() => null);
            if (res.ok) {
                setLumi(data);
            } else {
                alert(`LUMI request failed: ${data?.detail || res.status}`);
            }
        } catch (error) {
            console.error(`Error calling ${path}:`, error);
        }
        setBusy(false);
    }

    const logout = async () => {
        await post("/lumi/auth/logout");
        refreshDevice();
    }

    const showForm = !lumi || ["idle", "failed", "expired"].includes(lumi.state);

    return (
        <div className="flex flex-col gap-2 mt-4 p-3 border rounded">
            <p className="font-bold">LUMI connection (Q50, Q20)</p>

            {lumi?.state === "ready" && (
                <div className="flex flex-col gap-1">
                    <p>Connected as {lumi.username} ({lumi.account}, partition {lumi.partition})</p>
                    <p>Token expires: {formatTime(lumi.token_expires_at)}</p>
                    {Object.entries(lumi.devices || {}).map(([device, info]) => (
                        <div key={device} className="flex flex-row items-center gap-2">
                            <p className="w-full">
                                {LUMI_DEVICES[device] || device} layout: {
                                    info.layout === "ready" ? `loaded ${formatTime(info.fetched_at)}` :
                                    info.layout === "loading" ? "loading from LUMI…" :
                                    info.layout === "failed" ? "failed" : "not loaded"
                                }
                                {info.error && <span className="text-red-600"> ({info.error})</span>}
                            </p>
                            <CButton
                                type="button"
                                onClick={() => post("/lumi/refresh_layout", { device })}
                                loading={info.layout === "loading"}
                            >
                                Refresh
                            </CButton>
                        </div>
                    ))}
                    {(lumi.active_jobs || []).map(job => (
                        <p key={job.job_id}>
                            Job {job.job_id} ({LUMI_DEVICES[job.device] || job.device}, {job.kind === "run" ? `${job.circuits} circuits` : "layout"}): {job.state}
                        </p>
                    ))}
                    {Object.entries(lumi.workers || {}).map(([device, worker]) => (
                        <p key={`worker-${device}`}>
                            {LUMI_DEVICES[device] || device} worker: {
                                worker.jobs.length === 0 ? "stopped" :
                                worker.jobs.map(job =>
                                    `job ${job.job_id} ${job.state}${job.ends_at ? ` until ${formatTime(job.ends_at)}` : ""}` +
                                    (job.iqm ? ` (IQM job ${job.iqm.iqm_job_id.slice(0, 8)}: ${job.iqm.status} since ${new Date(job.iqm.updated_at * 1000).toLocaleTimeString()})` : "")
                                ).join(", ")
                            }
                            {worker.batches > 0 && `, ${worker.batches} batches running`}
                            {worker.error && <span className="text-red-600"> ({worker.error})</span>}
                        </p>
                    ))}
                    <div className="flex flex-row">
                        <CButton type="button" onClick={logout} loading={busy}>Log out</CButton>
                    </div>
                </div>
            )}

            {lumi?.error && (
                <p className="text-red-600">{lumi.error}</p>
            )}

            {showForm && (
                <div className="flex flex-col gap-2">
                    <input
                        type="password"
                        className="px-3 w-full py-2 border rounded"
                        placeholder="FireCREST token"
                        value={firecrestToken}
                        onChange={e => setFirecrestToken(e.target.value)}
                    />
                    <a
                        href="https://my.csc.fi/firecrest-token"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline text-blue-700"
                    >
                        Get a token from MyCSC
                    </a>
                    <input
                        className="px-3 w-full py-2 border rounded"
                        placeholder="Slurm project (e.g. project_462000xxx)"
                        value={account}
                        onChange={e => setAccount(e.target.value)}
                    />
                    <label className="flex flex-row items-center gap-2">
                        Slurm partition
                        <select
                            className="px-3 py-2 border rounded"
                            value={partition}
                            onChange={e => setPartition(e.target.value)}
                        >
                            {(lumi?.partitions || ["q_fiqci", "small"]).map(p => (
                                <option key={p} value={p}>{p}</option>
                            ))}
                        </select>
                    </label>
                    <div className="flex flex-row">
                        <CButton type="button" onClick={connect} loading={busy}>Connect</CButton>
                    </div>
                </div>
            )}
        </div>
    )
}

const AdminControls = ({ activeDevice, setActiveDevice, setMaxQubit, backendUrl, token, setIsAdmin, setToken, showAdminModal, setShowAdminModal, loading, setLoading }) => {

    const [paused, setPaused] = useState(false)
    const [deviceError, setDeviceError] = useState('')
    const [deviceNote, setDeviceNote] = useState('')

    useEffect(() => {
        const fetchPausedState = async () => {
            try {
                const res = await fetch(`${backendUrl}/get_paused`, {
                    method: "GET",
                    headers: { "X-Token": token },
                });
                if (res.ok) {
                    const data = await res.json();
                    setPaused(data.paused);
                }
            } catch (error) {
                console.error("Error fetching paused state:", error);
            }
        }
        // Re-check on open: the backend pauses the game by itself after inactivity
        if (showAdminModal) fetchPausedState();
    }, [showAdminModal]);

    const refreshDevice = async () => {
        try {
            const res = await fetch(`${backendUrl}/get_device`, { method: "GET" });
            if (res.ok) {
                const data = await res.json();
                if (data?.device) setActiveDevice(data.device);
                if (data?.max_qubit) setMaxQubit(data.max_qubit);
            }
        } catch (error) {
            console.error("Error fetching device:", error);
        }
    }

    const handleSetDevice = async (device) => {
        setLoading([...loading, device])
        setDeviceError('')
        setDeviceNote('')
        const res = await fetch(`${backendUrl}/set_device`, {
            body: JSON.stringify({ device }),
            headers: { "Content-Type": "application/json", "X-Token": token },
            method: "POST",
        });

        if (res.ok) {
            const body = await res.json();
            setActiveDevice(body.device);
            if (body.error) {
                setDeviceError(body.error);
            } else if (body.status === "loading") {
                setDeviceNote(`Loading the ${LUMI_DEVICES[device] || device} layout from LUMI, it is selected once that finishes…`);
            } else {
                refreshDevice();
            }
        } else {
            setActiveDevice(activeDevice)
            setDeviceError("Failed to set device");
        }
        setLoading(loading.filter(d => d !== device))

    }

    const handleLogout = async () => {
        try {
            await fetch(`${backendUrl}/admin/logout`, {
                method: "POST",
                headers: { "X-Token": token },
            });
        } catch (error) {
            console.error("Error logging out:", error);
        }
        localStorage.removeItem("adminToken");
        setIsAdmin(false);
        setToken("");
        setShowAdminModal(false);
    }

    const handleTogglePause = async () => {
        const res = await fetch(`${backendUrl}/toggle_pause`, {
            method: "POST",
            headers: { "X-Token": token },
        });

        if (res.ok) {
            const data = await res.json();
            alert(`Pause state changed: ${data.paused ? "Paused" : "Resumed"}`);
            setPaused(data.paused);
        } else {
            alert("Failed to toggle pause state");
        }
    }

    return (
        <CCard key={activeDevice + "card"} className="h-[90vh]">
            <CCardContent key={activeDevice + "content"} className="flex-1 min-h-0 overflow-y-auto">
                <CCardTitle className="font-bold">Admin Mode Active</CCardTitle>
                <p className="mt-2">You are currently logged in as an admin.</p>

                <div className="flex flex-row gap-2 mt-2">
                    <CTabButtons
                        value={activeDevice}
                        key={activeDevice}
                        onValueChange={(val) => setActiveDevice(val)}

                    >
                        {Object.entries(LUMI_DEVICES).map(([device, label]) => (
                            <CButton
                                key={device}
                                value={device}
                                type="button"
                                onClick={() => handleSetDevice(device)}
                                className="ml-auto"
                                loading={loading.includes(device)}
                            >
                                {label}
                            </CButton>
                        ))}

                        <CButton
                            value="simulator"
                            type="button"
                            onClick={() => handleSetDevice('simulator')}
                            className="ml-auto"
                            loading={loading.includes('simulator')}
                        >
                            Simulator
                        </CButton>
                    </CTabButtons>
                </div>
                {deviceError && (
                    <p className="text-red-600 mt-2">{deviceError}</p>
                )}
                {deviceNote && LUMI_DEVICES[activeDevice] === undefined && (
                    <p className="mt-2">{deviceNote}</p>
                )}

                <LumiConnection
                    backendUrl={backendUrl}
                    token={token}
                    showAdminModal={showAdminModal}
                    refreshDevice={refreshDevice}
                />

                <div className="flex flex-row justify-start gap-2 mt-2">
                    <CButton
                        key={paused ? "resume" : "pause"}
                        type="button"
                        onClick={handleTogglePause}
                        className="ml-auto"
                    >
                        {paused ? "Resume" : "Pause"}
                    </CButton>
                    <p className='w-full'></p>
                </div>

            </CCardContent>
            <CCardActions>
                <CButton
                    type="button"
                    onClick={handleLogout}
                >
                    Logout
                </CButton>
            </CCardActions>
        </CCard>
    )
}

export const AdminModal = ({ activeDevice, setActiveDevice, setMaxQubit, showAdminModal, setShowAdminModal, isAdmin, backendUrl, setIsAdmin, token, setToken }) => {

    const [loading, setLoading] = useState([])

    return (
        <CModal value={showAdminModal} dismissable={loading.length === 0} onChangeValue={e => setShowAdminModal(e.detail)}>
            {!isAdmin && (
                <LoginForm
                    setShowAdminModal={setShowAdminModal}
                    backendUrl={backendUrl}
                    setIsAdmin={setIsAdmin}
                    setToken={setToken}
                />
            )}
            {isAdmin && (
                <AdminControls
                    activeDevice={activeDevice}
                    setActiveDevice={setActiveDevice}
                    setMaxQubit={setMaxQubit}
                    backendUrl={backendUrl}
                    token={token}
                    setIsAdmin={setIsAdmin}
                    setToken={setToken}
                    showAdminModal={showAdminModal}
                    setShowAdminModal={setShowAdminModal}
                    loading={loading}
                    setLoading={setLoading}
                />
            )}
        </CModal>
    )
}

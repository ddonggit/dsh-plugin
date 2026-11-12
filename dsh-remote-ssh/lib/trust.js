/**
 * Short-lived consent for destructive commands. Only the answers the user just
 * gave are remembered: a machine window (minutes) or one live agent (session).
 * Nothing is persisted, so a DSH restart asks again.
 */
export function createTrustStore({ minutes = 30 } = {}) {
  const machineUntil = new Map()
  const agents = new WeakSet()
  const requested = Number(minutes)
  const windowMs = (Number.isFinite(requested) && requested > 0 ? requested : 30) * 60_000

  return {
    covers(machineId, agent, now = Date.now()) {
      if (agent && agents.has(agent)) return true
      const key = String(machineId ?? '')
      const until = machineUntil.get(key)
      if (until === undefined) return false
      if (until <= now) {
        machineUntil.delete(key)
        return false
      }
      return true
    },
    trustMachine(machineId, now = Date.now()) {
      machineUntil.set(String(machineId ?? ''), now + windowMs)
    },
    trustSession(agent) {
      if (agent) agents.add(agent)
    },
    forgetMachine(machineId) {
      machineUntil.delete(String(machineId ?? ''))
    },
    get windowMs() {
      return windowMs
    },
  }
}

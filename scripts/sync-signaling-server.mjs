import http from 'node:http'

const PORT = Number(process.env.NETRONOME_SIGNALING_PORT || 8787)
const HOST = process.env.NETRONOME_SIGNALING_HOST || '0.0.0.0'

/** @type {Map<string, { peers: Map<string, { role: string }>, queues: Map<string, Array<{ fromPeerId: string, signal: unknown }>>, history: Array<{ fromPeerId: string, signal: unknown }> }>} */
const rooms = new Map()

const json = (statusCode, payload) => ({
    statusCode,
    headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
    },
    body: JSON.stringify(payload)
})

const getRoom = (roomId) => {
    if (!rooms.has(roomId)) {
        rooms.set(roomId, {
            peers: new Map(),
            queues: new Map(),
            history: []
        })
    }
    return rooms.get(roomId)
}

const cleanupRoom = (roomId) => {
    const room = rooms.get(roomId)
    if (!room) {
        return
    }
    if (room.peers.size === 0) {
        rooms.delete(roomId)
    }
}

const readJson = async (request) => {
    const chunks = []
    for await (const chunk of request) {
        chunks.push(chunk)
    }
    const raw = Buffer.concat(chunks).toString('utf8')
    return raw ? JSON.parse(raw) : {}
}

const server = http.createServer(async (request, response) => {
    if (!request.url) {
        response.writeHead(400).end()
        return
    }

    if (request.method === 'OPTIONS') {
        const reply = json(204, {})
        response.writeHead(reply.statusCode, reply.headers)
        response.end()
        return
    }

    const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`)

    try {
        if (request.method === 'POST' && url.pathname === '/join') {
            const { roomId, peerId, role } = await readJson(request)
            if (!roomId || !peerId || !role) {
                const reply = json(400, { error: 'roomId, peerId, and role are required' })
                response.writeHead(reply.statusCode, reply.headers)
                response.end(reply.body)
                return
            }

            const room = getRoom(roomId)
            room.peers.set(peerId, { role })
            if (!room.queues.has(peerId)) {
                room.queues.set(peerId, room.history.filter((entry) => entry.fromPeerId !== peerId))
            }

            const reply = json(200, { ok: true, peers: [...room.peers.keys()].filter((id) => id !== peerId) })
            response.writeHead(reply.statusCode, reply.headers)
            response.end(reply.body)
            return
        }

        if (request.method === 'POST' && url.pathname === '/leave') {
            const { roomId, peerId } = await readJson(request)
            const room = roomId ? rooms.get(roomId) : null
            room?.peers.delete(peerId)
            room?.queues.delete(peerId)
            cleanupRoom(roomId)
            const reply = json(200, { ok: true })
            response.writeHead(reply.statusCode, reply.headers)
            response.end(reply.body)
            return
        }

        if (request.method === 'POST' && url.pathname === '/signal') {
            const { roomId, peerId, signal } = await readJson(request)
            if (!roomId || !peerId || !signal) {
                const reply = json(400, { error: 'roomId, peerId, and signal are required' })
                response.writeHead(reply.statusCode, reply.headers)
                response.end(reply.body)
                return
            }

            const room = getRoom(roomId)
            room.history.push({
                fromPeerId: peerId,
                signal
            })
            if (room.history.length > 50) {
                room.history.shift()
            }
            for (const [targetPeerId, queue] of room.queues.entries()) {
                if (targetPeerId === peerId) {
                    continue
                }
                queue.push({
                    fromPeerId: peerId,
                    signal
                })
            }

            const reply = json(200, { ok: true })
            response.writeHead(reply.statusCode, reply.headers)
            response.end(reply.body)
            return
        }

        if (request.method === 'GET' && url.pathname === '/poll') {
            const roomId = url.searchParams.get('roomId')
            const peerId = url.searchParams.get('peerId')
            if (!roomId || !peerId) {
                const reply = json(400, { error: 'roomId and peerId are required' })
                response.writeHead(reply.statusCode, reply.headers)
                response.end(reply.body)
                return
            }

            const room = getRoom(roomId)
            const queue = room.queues.get(peerId) || []
            room.queues.set(peerId, [])

            const reply = json(200, { signals: queue })
            response.writeHead(reply.statusCode, reply.headers)
            response.end(reply.body)
            return
        }

        const reply = json(404, { error: 'Not found' })
        response.writeHead(reply.statusCode, reply.headers)
        response.end(reply.body)
    } catch (error) {
        const reply = json(500, {
            error: error instanceof Error ? error.message : 'Unknown server error'
        })
        response.writeHead(reply.statusCode, reply.headers)
        response.end(reply.body)
    }
})

server.listen(PORT, HOST, () => {
    console.log(`Netronome signaling server listening on http://${HOST}:${PORT}`)
})

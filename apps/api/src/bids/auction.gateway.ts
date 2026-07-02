import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { webOrigin } from '../config/origin';

@WebSocketGateway({
  cors: {
    origin: webOrigin(process.env.WEB_ORIGIN),
    credentials: true
  }
})
export class AuctionGateway implements OnGatewayConnection {
  @WebSocketServer()
  server!: Server;

  handleConnection(socket: Socket) {
    socket.emit('connected', { socketId: socket.id });
  }

  @SubscribeMessage('auction:join')
  joinAuction(@ConnectedSocket() socket: Socket, @MessageBody() body: { auctionId: string }) {
    socket.join(this.room(body.auctionId));
    return { joined: body.auctionId };
  }

  @SubscribeMessage('auction:leave')
  leaveAuction(@ConnectedSocket() socket: Socket, @MessageBody() body: { auctionId: string }) {
    socket.leave(this.room(body.auctionId));
    return { left: body.auctionId };
  }

  emitBidAccepted(auctionId: string, payload: unknown) {
    this.server.to(this.room(auctionId)).emit('bid:accepted', payload);
    this.server.emit('auction:updated', payload);
  }

  private room(auctionId: string) {
    return `auction:${auctionId}`;
  }
}

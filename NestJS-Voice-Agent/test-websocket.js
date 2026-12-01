const { io } = require('socket.io-client');

const socket = io('http://localhost:3000/voice-agent');

socket.on('connect', () => {
  console.log('Connected to NestJS!');
  console.log('Socket ID:', socket.id);

  socket.emit('voice:ping', {
    message: 'Hello NestJS Voice Agent',
  });
});

socket.on('voice:pong', (data) => {
  console.log('Server response:', data);
  socket.disconnect();
});

socket.on('connect_error', (error) => {
  console.error('Connection error:', error.message);
});
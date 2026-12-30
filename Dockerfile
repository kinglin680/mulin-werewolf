FROM node:22-alpine
WORKDIR /app
COPY package.json server.js ./
COPY cloudfunctions ./cloudfunctions
COPY miniprogram/audio ./miniprogram/audio
COPY miniprogram/forest.svg ./miniprogram/forest.svg
COPY miniprogram/pages/table/presentation.js ./miniprogram/pages/table/presentation.js
COPY web ./web
ENV PORT=3000
EXPOSE 3000
CMD ["node", "server.js"]

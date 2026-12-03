FROM node:26-alpine

WORKDIR /app

COPY package*.json ./

# RUN npm install --> it is for basic
# for production, we can use npm ci to install dependencies from package-lock.json
RUN npm ci --omit=dev

COPY . .

ENTRYPOINT ["node"]
CMD ["src/server.js"]
EXPOSE 5000
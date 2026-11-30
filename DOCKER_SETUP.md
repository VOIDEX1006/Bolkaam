# Add Docker to BolKaam (required by the hackathon)

Copy these 4 files into the ROOT of your project (next to package.json):
  Dockerfile, docker-compose.yml, .dockerignore, .env.example

Test on your laptop (needs Docker Desktop running):
  docker compose up --build
Open http://localhost:3000  → BolKaam must load. No .env file needed.
Stop: Ctrl+C, then  docker compose down

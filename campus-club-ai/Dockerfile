FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /workspace/campus_club_backend

COPY campus_club_backend/requirements.txt /workspace/campus_club_backend/requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY campus_club_backend /workspace/campus_club_backend
COPY campus_club_frontend /workspace/campus_club_frontend

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload", "--reload-dir", "/workspace/campus_club_backend"]

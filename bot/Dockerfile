FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY monvy_bot ./monvy_bot
ENV PYTHONUNBUFFERED=1
CMD ["python", "-m", "monvy_bot"]

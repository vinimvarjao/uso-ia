FROM python:3.12-alpine
ENV PYTHONDONTWRITEBYTECODE=1
COPY app /srv/app
COPY www /srv/www
RUN mkdir -p /srv/www/data && chmod -R a+rX /srv
USER 101:101
EXPOSE 80
CMD ["python3", "/srv/app/server.py"]
